// Einstieg: Datei laden, Papierliste, Wechsel zwischen den Seiten. Welche Seite offen ist, steht in
// der Adresse (#papier/3/renditen), damit die Wischgeste "zurueck" funktioniert.
import {
  auswahl, einheit, el, hinweis, kopf, vergleicheNamen, zustand } from "./bausteine.js";
import { Datenbank, gespeicherte, speichere } from "./daten.js";
import { depotseite } from "./depot.js";
import { ereignisliste } from "./ereignisse.js";
import { hilfeseite, oeffneHilfe, verlasseHilfe } from "./hilfe.js";
import { papierseite, REITER } from "./papier.js";
import { portfolioseite } from "./portfolio.js";
import { qualitaetsseite } from "./qualitaet.js";
import { veraenderung } from "./rechnen.js";
import { spielseite } from "./spiel.js";
import { liesSpiele } from "./spielstand.js";
import { vergleichseite } from "./vergleich.js";
import { wirtschaftsseite } from "./wirtschaft.js";
import { datum, kursstellen, mitVorzeichen, zahl } from "./zahlen.js";

const ALT_AB_TAGEN = 6;                  // wie in kurse/oberflaeche.py
const minus = w => w === undefined ? undefined : -w;
const SORTIERUNG = {
  name: ["Nach Name", vergleicheNamen],
  plus: ["Größter Anstieg", (a, b) => nachWert(a, b, r => minus(veraenderung(r)?.wert))],
  minus: ["Größter Rückgang", (a, b) => nachWert(a, b, r => veraenderung(r)?.wert)],
  alt: ["Ältester Stand", (a, b) => nachWert(a, b, r => r.stand)],
};

const $ = id => document.getElementById(id);
const inhalt = $("inhalt");

/** Reihen ohne Wert stehen immer am Ende. */
function nachWert(a, b, wert) {
  const x = wert(a) ?? null, y = wert(b) ?? null;
  return x === null || y === null ? (x === null) - (y === null) : x - y;
}

const kalendertag = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
const heute = () => kalendertag(new Date());
const zeitpunkt = d => d.toLocaleString("de-DE",
  { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

// --- Datei ------------------------------------------------------------------

function dateiknopf(text, wichtig) {
  // Kein "accept": iOS kennt die Endung .db nicht und wuerde die Datei grau zeigen
  const feld = el("input", { type: "file", hidden: true });
  const knopf = el("button", { type: "button", className: wichtig ? "knopf wichtig" : "knopf" }, text);
  knopf.onclick = () => feld.click();
  feld.onchange = () => { if (feld.files[0]) ladeDatei(feld.files[0]); };
  return el("div", {}, knopf, feld);
}

function start(meldung) {
  kopf("Kurse");
  $("leiste").hidden = true;
  inhalt.replaceChildren();
  if (meldung) inhalt.append(el("p", { className: "fehler", role: "alert" }, meldung));
  inhalt.append(
    hinweis(zustand.db
      ? "Die bisherige Datenbank bleibt unverändert auf dem Gerät."
      : "Noch keine Datenbank auf diesem Gerät.\n\nSpeichere sie am Mac in der Kurs-App mit "
        + "„Für iPhone speichern …“ in iCloud Drive und wähle sie hier aus. Sie bleibt auf dem "
        + "iPhone und wird nirgendwohin geschickt."),
    dateiknopf("Datenbank laden", true));
  if (zustand.db) {
    const knopf = el("button", { type: "button", className: "knopf" }, "Zurück zur Liste");
    knopf.onclick = zeige;
    inhalt.append(knopf);
  }
}

function uebernehmen(db, datei) {
  zustand.db?.schliesse();
  Object.assign(zustand, { db, datei, papiere: db.papiere(), watchlists: db.watchlists(),
    puffer: new Map(), reihe: null, rollen: 0 });
  if (!zustand.watchlists.some(w => String(w.id) === zustand.watchlist)) zustand.watchlist = "";
}

export async function ladeDatei(datei) {
  kopf("Kurse");
  inhalt.replaceChildren(hinweis("Datenbank wird gelesen …"));
  let db;
  try {
    const bytes = new Uint8Array(await datei.arrayBuffer());
    db = await Datenbank.oeffne(bytes);
    const eintrag = { bytes, name: datei.name, geladen: Date.now() };
    try {
      await speichere(eintrag);
    } catch (e) {
      throw new Error("Die Datenbank passt nicht in den Speicher dieses Geräts.");
    }
    uebernehmen(db, { name: eintrag.name, geladen: eintrag.geladen });
  } catch (e) {
    if (db && db !== zustand.db) db.schliesse();
    start(e.name === "NotReadableError"
      ? "Die Datei ließ sich nicht lesen. Ist sie in iCloud schon vollständig geladen?" : e.message);
    return;
  }
  navigator.storage?.persist?.().catch(() => {});
  if (location.hash) location.hash = ""; else zeige();
}

// --- Seitenwechsel --------------------------------------------------------------

const SEITEN = { vergleich: vergleichseite, portfolio: portfolioseite, spiel: spielseite, depot: depotseite, mehr: mehrseite,
  wirtschaft: wirtschaftsseite, ereignisse: ereignisliste, qualitaet: qualitaetsseite, hilfe: hilfeseite };
const HILFE = { mehr: "ueberblick", spiel: "boersenspiel", depot: "boersenspiel", qualitaet: "datenqualitaet" };     // sonst heisst sie wie der Bereich
const UNTER_MEHR = { wirtschaft: ["Wirtschaft", "Inflation, Arbeitslosigkeit, BIP, Leitzins"],
  ereignisse: ["Ereignisse", "Liste aller Ereignisse, Auswertung beim Papier"],
  qualitaet: ["Datenqualität", "Auffälligkeiten und Abgleich der Quellen"],
  hilfe: ["Hilfe und Kurse", "Bedienung, zwei Kurse zum Mitmachen, Glossar"] };
let zuletzt = "", hilfe = "papiere";     // hilfe: Seite, die das Fragezeichen oeffnet
$("fragezeichen").onclick = () => oeffneHilfe(`bedienung/${hilfe}`);

function zeige() {
  const [bereich, id, reiter] = location.hash.slice(1).split("/");
  const reihen = bereich === "papier" && zustand.papiere.get(Number(id));
  verlasseHilfe();
  $("fragezeichen").hidden = !zustand.db || bereich === "hilfe";      // die Hilfe steht in der Datenbank
  if (!zustand.db) return start();
  hilfe = reihen ? (REITER.find(r => r[0] === reiter) ?? REITER[0])[0]
    : bereich in SEITEN ? HILFE[bereich] ?? bereich : "papiere";
  $("leiste").hidden = false;
  for (const verweis of $("leiste").children) {
    const ziel = verweis.getAttribute("href").slice(1);
    if (ziel === (bereich in UNTER_MEHR ? "mehr" : bereich === "depot" ? "spiel" : bereich in SEITEN ? bereich : "papiere")) verweis.setAttribute("aria-current", "page");
    else verweis.removeAttribute("aria-current");
  }
  const seite = reihen ? `papier/${id}` : bereich;
  if (reihen) papierseite(inhalt, reihen, reiter);
  else if (bereich in SEITEN) SEITEN[bereich](inhalt, heute(), id);
  else listenseite();
  // Beim Wechsel des Reiters nach oben, zurueck in der Liste an die alte Stelle; die Hilfe blaettert selbst
  if (bereich !== "hilfe") window.scrollTo(0, reihen || bereich in SEITEN || seite === zuletzt ? 0 : zustand.rollen);
  zuletzt = seite;
}

function mehrseite() {
  kopf("Mehr");
  inhalt.replaceChildren(el("ul", { className: "liste" }, ...Object.entries(UNTER_MEHR)
    .map(([ziel, [name, text]]) => {
      const knopf = el("button", { type: "button" }, el("span", {}, name),
        el("span", { "aria-hidden": "true" }, "›"), el("small", {}, text));
      knopf.onclick = () => { location.hash = ziel; };
      return el("li", {}, knopf);
    })));
}

// --- Liste ------------------------------------------------------------------------

function listenseite() {
  kopf("Kurse");
  const liste = el("ul", { className: "liste" });
  const suche = el("input", { type: "search", placeholder: "Name, Symbol, ISIN, WKN",
    value: zustand.suche, "aria-label": "Suchen", autocomplete: "off", spellcheck: false });
  suche.oninput = () => { zustand.suche = suche.value; fuelleListe(liste); };
  const filter = el("div", { className: "filter" }, suche,
    auswahl("Watchlist", [["", "Alle Papiere"], ...zustand.watchlists.map(w => [w.id, w.name])],
      zustand.watchlist, w => { zustand.watchlist = w; fuelleListe(liste); }),
    auswahl("Sortierung", Object.entries(SORTIERUNG).map(([k, [text]]) => [k, text]),
      zustand.sortierung, w => { zustand.sortierung = w; fuelleListe(liste); }));
  fuelleListe(liste);
  inhalt.replaceChildren(standzeile(), filter, liste,
    hinweis(`Datei „${zustand.datei.name}“, auf dieses Gerät geladen am `
      + zeitpunkt(new Date(zustand.datei.geladen)), true));
}

/** Wie alt die Kurse sind. Ob am Mac schon neuere liegen, kann die Seite nicht erkennen. */
function standzeile() {
  const stand = zustand.db.stand(), tage = stand ? Math.max(0, heute() - kalendertag(stand)) : 0;
  const alter = tage === 0 ? "heute" : tage === 1 ? "gestern" : `vor ${tage} Tagen`;
  return el("div", { className: "stand" },
    el("span", { className: tage >= ALT_AB_TAGEN ? "alt" : "" },
      stand ? `Am Mac aktualisiert: ${alter}, ${zeitpunkt(stand)}` : "Am Mac noch nicht aktualisiert"),
    dateiknopf("Neu laden"));
}

function fuelleListe(liste) {
  const worte = zustand.suche.toLowerCase().split(/\s+/).filter(Boolean);
  const nur = zustand.watchlists.find(w => String(w.id) === zustand.watchlist)?.papiere;
  const passend = [...zustand.papiere.values()].filter(reihen => {
    if (nur && !nur.has(reihen[0].papier_id)) return false;
    const text = reihen.flatMap(r => [r.name, r.symbol, r.isin, r.wkn]).join(" ").toLowerCase();
    return worte.every(w => text.includes(w));
  }).map(reihen => reihen[0]);
  const ordnung = SORTIERUNG[zustand.sortierung][1];
  passend.sort((a, b) => ordnung(a, b) || vergleicheNamen(a, b));
  liste.replaceChildren(...passend.map(zeile));
  if (!passend.length) liste.append(el("li", { className: "hinweis" },
    zustand.papiere.size ? "Kein Papier gefunden." : "Die Datenbank enthält noch keine Papiere."));
}

function zeile(r) {
  const v = veraenderung(r), alter = r.stand === null ? 0 : heute() - r.stand;
  const kurs = r.kurs === null ? "–"
    : `${zahl(r.kurs, r.art === "zins" ? 2 : kursstellen(r.kurs))} ${einheit(r)}`;
  const stand = el("small", {}, r.stand === null ? "keine Kurse" : datum(r.stand));
  if (alter >= ALT_AB_TAGEN) {
    stand.className = "alt";
    stand.append(` (${alter} Tage alt)`);
  }
  const knopf = el("button", { type: "button" },
    el("span", { className: "name" }, r.name), el("span", { className: "rechts" }, kurs),
    stand, el("small", { className: "rechts" }, v ? `${mitVorzeichen(v.wert)} ${v.einheit}` : "–"));
  knopf.onclick = () => {
    zustand.rollen = window.scrollY;
    location.hash = `papier/${r.papier_id}`;
  };
  return el("li", {}, knopf);
}

// --- Start ----------------------------------------------------------------------

async function beginne() {
  window.addEventListener("hashchange", zeige);
  history.scrollRestoration = "manual";
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  try {
    await liesSpiele();
    const eintrag = await gespeicherte();
    if (eintrag) uebernehmen(await Datenbank.oeffne(eintrag.bytes), eintrag);
  } catch (e) {
    return start(e.message || "Die gespeicherte Datenbank ließ sich nicht öffnen.");
  }
  zeige();
}

export const bereit = beginne();
