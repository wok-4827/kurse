// Hilfe und Kurse, Gegenstueck zu kurse/hilfefenster.py: Inhaltsverzeichnis, Suche, Seiten.
// Texte und Bilder kommen aus der geladenen Datenbank; in diesem oeffentlichen Ordner stehen sie nicht.
import { el, hinweis, kopf, zustand } from "./bausteine.js";
import { darstellen } from "./markdown.js";

const MERKER = "kursapp-hilfe";          // zuletzt gelesene Seite, nur auf diesem Geraet
const jetzt = () => location.hash.slice(1);

let texte = null;                        // erst lesen, wenn jemand die Hilfe oeffnet
let suchtext = "", offen = new Set();
let gezeigt = null;                      // Adresse der offenen Hilfeseite
const herkunft = [], stellen = new Map();  // Weg hierher und wie weit dort geblaettert war
let neu = null, sprung = false;          // Ziel des eben angetippten Verweises; an die alte Stelle?

/** Liest die Hilfe einmal je Datenbank; false, wenn sie keine enthaelt */
function lade() {
  if (texte?.db === zustand.db) return true;
  for (const b of Object.values(texte?.bilder ?? {})) URL.revokeObjectURL(b.src);
  texte = null;
  const h = zustand.db.hilfe();
  if (!h) return false;
  texte = { db: zustand.db, bereiche: new Map(h.seiten.map(s => [s.bereich, s.bereichstitel])),
    seiten: new Map(h.seiten.map(s => [s.id, s])),
    bilder: Object.fromEntries(h.bilder.map(b => [b.name, { width: b.breite, height: b.hoehe,
      src: URL.createObjectURL(new Blob([b.daten], { type: "image/png" })) }])) };
  return true;
}

/** Oeffnet eine Hilfeseite; "zurueck" fuehrt von dort hierher. */
export function oeffneHilfe(seite) {
  herkunft.push(jetzt());
  neu = `hilfe/${seite}`;
  location.hash = neu;
}

function merkeStelle() {
  if (gezeigt === null) return;
  stellen.set(gezeigt, window.scrollY);
  if (texte.seiten.has(gezeigt.slice(6))) try {
    localStorage.setItem(MERKER, JSON.stringify({ seite: gezeigt.slice(6), y: Math.round(window.scrollY) }));
  } catch { /* ohne Speicher gibt es nur kein "Weiterlesen" */ }
}
document.addEventListener("visibilitychange", () => { if (document.hidden) merkeStelle(); });

/** Vor jedem Seitenwechsel aufzurufen, solange der alte Inhalt noch steht. */
export function verlasseHilfe() {
  merkeStelle();
  gezeigt = null;
}

function gemerkt() {
  try {
    const m = JSON.parse(localStorage.getItem(MERKER));
    return texte.seiten.has(m?.seite) ? m : null;
  } catch {
    return null;
  }
}

export function hilfeseite(inhalt) {
  const hier = jetzt();
  // Weiter ueber einen Verweis: herkunft endet mit der vorigen Seite. Zurueck: sie endet mit dieser.
  const weiter = neu === hier, zurueck = !weiter && herkunft[herkunft.length - 1] === hier;
  neu = null;
  if (zurueck) herkunft.pop();
  else if (!weiter) herkunft.length = 0;
  if (!lade()) {
    kopf("Hilfe", herkunft.length ? ["Zurück", () => history.back()] : ["Mehr", "mehr"]);
    inhalt.replaceChildren(hinweis("Diese Datenbank enthält noch keine Hilfe. Bitte in der Kurs-App am Mac mit "
      + "„Für iPhone speichern …“ neu speichern und hier laden."));
    window.scrollTo(0, 0);
    return;
  }
  gezeigt = hier;
  const seite = texte.seiten.get(hier.slice(6));
  if (seite) zeigeSeite(inhalt, seite);
  else inhaltsverzeichnis(inhalt);
  const fund = seite && !zurueck && inhalt.querySelector("mark");
  if (fund) fund.scrollIntoView({ block: "center" });
  else window.scrollTo(0, zurueck || sprung ? stellen.get(hier) ?? 0 : 0);
  sprung = false;
}

// --- Seite --------------------------------------------------------------------------

function zeigeSeite(inhalt, s) {
  const davor = herkunft[herkunft.length - 1];
  kopf(texte.bereiche.get(s.bereich), davor === undefined || davor === "hilfe" ? ["Hilfe", "hilfe"]
    : ["Zurück", () => history.back()]);
  const ort = el("article", { className: "text" }, el("h2", {}, s.titel),
    ...darstellen(s.text.slice(s.text.indexOf("\n") + 1), ziel =>
      "#hilfe" + new URL(ziel, `https://x/${s.id}`).pathname.replace(/\.md$/, ""), texte.bilder));
  for (const a of ort.querySelectorAll("a")) a.onclick = e => {
    e.preventDefault();
    oeffneHilfe(a.getAttribute("href").slice(7));
  };
  markiere(ort);
  inhalt.replaceChildren(ort);
}

/** Hebt die Suchworte im Text hervor. */
function markiere(ort) {
  const worte = suchtext.toLowerCase().split(/\s+/).filter(Boolean);
  if (!worte.length) return;
  const muster = new RegExp(worte.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "gi");
  const knoten = [], lauf = document.createTreeWalker(ort, NodeFilter.SHOW_TEXT);
  while (lauf.nextNode()) knoten.push(lauf.currentNode);
  for (const k of knoten) {
    const teile = [];
    let ab = 0;
    for (const t of k.data.matchAll(muster)) {
      teile.push(k.data.slice(ab, t.index), el("mark", {}, t[0]));
      ab = t.index + t[0].length;
    }
    if (teile.length) k.replaceWith(...teile, k.data.slice(ab));
  }
}

// --- Inhaltsverzeichnis und Suche ----------------------------------------------------------

/** Lesbarer Text ohne Auszeichnung und Verweisziele, wie nur_text in kurse/hilfe.py */
const nurText = s => s.nurText ??= s.text.replace(/\]\([^)]*\)/g, "").replace(/[*#`|![\]]/g, " ")
  .toLowerCase().split(/\s+/).filter(Boolean).join(" ");

/** Seiten, die jedes Wort enthalten; Treffer im Titel zuerst */
export function suche(seiten, eingabe) {
  const worte = eingabe.toLowerCase().split(/\s+/).filter(Boolean);
  const imTitel = s => worte.every(w => s.titel.toLowerCase().includes(w));
  const treffer = seiten.filter(s => worte.every(w => nurText(s).includes(w)));
  return worte.length ? [...treffer.filter(imTitel), ...treffer.filter(s => !imTitel(s))] : treffer;
}

function eintrag(s, zusatz = "") {
  const knopf = el("button", { type: "button" }, el("span", {}, s.titel),
    el("span", { "aria-hidden": "true" }, "›"), ...zusatz ? [el("small", {}, zusatz)] : []);
  knopf.onclick = () => oeffneHilfe(s.id);
  return el("li", {}, knopf);
}

function inhaltsverzeichnis(inhalt) {
  kopf("Hilfe und Kurse", ["Mehr", "mehr"]);
  const alle = [...texte.seiten.values()], ort = el("div");
  const zeige = () => {
    if (!suchtext.trim()) return ort.replaceChildren(...weiterlesen(), ...[...texte.bereiche].map(([b, name]) => {
      const bereich = el("details", { open: offen.has(b) }, el("summary", {}, name),
        el("ul", { className: "liste" }, ...alle.filter(s => s.bereich === b).map(s => eintrag(s))));
      bereich.ontoggle = () => { if (bereich.open) offen.add(b); else offen.delete(b); };
      return bereich;
    }));
    const treffer = suche(alle, suchtext), n = treffer.length;
    ort.replaceChildren(hinweis(n ? `${n} Seite${n === 1 ? "" : "n"}` : "Nichts gefunden.", true),
      el("ul", { className: "liste" }, ...treffer.map(s => eintrag(s, texte.bereiche.get(s.bereich)))));
  };
  const feld = el("input", { type: "search", placeholder: "Hilfe durchsuchen", value: suchtext,
    "aria-label": "Hilfe durchsuchen", autocomplete: "off", spellcheck: false });
  feld.oninput = () => { suchtext = feld.value; zeige(); };
  zeige();
  inhalt.replaceChildren(el("div", { className: "filter" }, feld), ort);
}

function weiterlesen() {
  const m = gemerkt();
  if (!m) return [];
  const s = texte.seiten.get(m.seite);
  const knopf = el("button", { type: "button", className: "knopf" }, "Weiterlesen: ", s.titel);
  knopf.onclick = () => {
    stellen.set(`hilfe/${m.seite}`, m.y);
    sprung = true;
    oeffneHilfe(m.seite);
  };
  return [knopf];
}
