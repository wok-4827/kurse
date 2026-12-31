// Gemeinsamer Zustand und Bausteine der Oberflaeche.
import { Chart } from "./chart.js";
import { inEur, untereinheit } from "./rechnen.js";
import { datum } from "./zahlen.js";

export const zustand = {
  db: null, papiere: new Map(), watchlists: [], datei: null, puffer: new Map(),
  suche: "", watchlist: "", sortierung: "name", rollen: 0,
  zeitraum: "5 J", log: false, bereinigt: false, ereignisse: false,
};

/** Element anlegen. Inhalte aus der Datenbank kommen nur als Text hinein, nie als HTML. */
export function el(art, eigenschaften = {}, ...kinder) {
  const e = document.createElement(art);
  for (const [name, wert] of Object.entries(eigenschaften))
    if (name.includes("-")) e.setAttribute(name, wert); else e[name] = wert;
  e.append(...kinder);
  return e;
}

/** zurueck: [Text, Adresse oder Funktion] fuer den Knopf oben links */
export function kopf(titel, zurueck = null) {
  document.getElementById("titel").textContent = titel;
  const knopf = document.getElementById("zurueck");
  knopf.hidden = !zurueck;
  if (!zurueck) return;
  knopf.textContent = `‹ ${zurueck[0]}`;
  knopf.onclick = typeof zurueck[1] === "function" ? zurueck[1] : () => { location.hash = zurueck[1]; };
}

export const vergleicheNamen = (a, b) => a.name.localeCompare(b.name, "de", { sensitivity: "base" });
export const einheit = r => r.art === "zins" ? "%" : r.waehrung || "";
export const hinweis = (text, klein = false) =>
  el("p", { className: klein ? "hinweis klein" : "hinweis" }, text);

export function auswahl(name, eintraege, gewaehlt, beiWahl) {
  const feld = el("select", { "aria-label": name });
  for (const [wert, text] of eintraege) feld.append(el("option", { value: wert }, text));
  feld.value = gewaehlt;
  feld.onchange = () => beiWahl(feld.value);
  return feld;
}

/** Auswahl mit sichtbarer Beschriftung darueber */
export const beschriftet = (name, ...rest) =>
  el("label", { className: "feld" }, el("span", {}, name), auswahl(name, ...rest));

export function haken(text, an, beiWahl, moeglich = true) {
  const feld = el("input", { type: "checkbox", checked: an && moeglich, disabled: !moeglich });
  feld.onchange = () => beiWahl(feld.checked);
  return el("label", {}, feld, el("span", {}, text));
}

/** Eingabe einer Zahl mit Beschriftung; ungueltige Eingaben springen auf den alten Wert zurueck.
    Ganze Zahlen, wenn stellen 0 ist, sonst hoechstens so viele Nachkommastellen */
export function zahlenfeld(name, wert, [von, bis], stellen, beiWahl) {
  const text = w => String(w).replace(".", ",");
  const feld = el("input", { type: "text", inputMode: stellen ? "decimal" : "numeric", value: text(wert),
    autocomplete: "off" });
  feld.onchange = () => {
    const roh = feld.value.trim().replace(",", "."), w = Number(Number(roh).toFixed(stellen));
    const gueltig = roh !== "" && w >= von && w <= bis;
    if (gueltig) wert = w;
    feld.value = text(wert);
    if (gueltig) beiWahl(w);
  };
  return el("label", { className: "feld" }, el("span", {}, name), feld);
}

/** Rechnet, sobald "Wird berechnet" zu sehen ist; ein Fehler erscheint als Text. Nur der letzte
    Aufruf je Ort zaehlt. */
export function rechneSpaeter(ort, arbeit) {
  const auftrag = ort.auftrag = {};
  ort.replaceChildren(hinweis("Wird berechnet …"));
  setTimeout(() => {
    if (ort.auftrag !== auftrag || !ort.isConnected) return;
    try {
      ort.replaceChildren(...arbeit());
    } catch (e) {
      ort.replaceChildren(hinweis(e.message));
    }
  }, 30);
}

/** Zwei Spalten: Name und Wert */
export function tabelle(titel, werte) {
  const t = el("table");
  for (const [name, wert] of werte)
    t.append(el("tr", {}, el("th", { scope: "row" }, name), el("td", {}, wert || "–")));
  return [el("h2", {}, titel), t];
}

/** Viele Spalten: seitlich verschiebbar, die erste bleibt stehen. zeilen: [[Element, text, ...]] */
export function breiteTabelle(koepfe, zeilen) {
  return el("div", { className: "breit", tabIndex: 0, role: "region", "aria-label": "Tabelle" },
    el("table", {},
      el("thead", {}, el("tr", {}, ...koepfe.map(k => el("th", { scope: "col" }, k)))),
      el("tbody", {}, ...zeilen.map(([name, ...werte]) =>
        el("tr", {}, el("th", { scope: "row" }, name), ...werte.map(w => el("td", {}, w)))))));
}

export function farbfeld(farbe) {
  const feld = el("i", { className: "farbe", "aria-hidden": "true" });
  feld.style.background = `var(${farbe})`;
  return feld;
}

/** Legende mit Werten: linien [{name, farbe, werte}]; zeige(i) traegt die Werte eines Tages ein */
export function legende(tage, linien, text) {
  const kopfzeile = el("small"), werte = linien.map(() => el("b"));
  return {
    element: el("div", { className: "legende" }, kopfzeile, ...linien.map((l, k) =>
      el("div", {}, farbfeld(l.farbe), el("span", {}, l.name), werte[k]))),
    zeige(i) {
      const hier = i ?? tage.length - 1;
      kopfzeile.textContent = datum(tage[hier]);
      linien.forEach((l, k) => { werte[k].textContent = text(l.werte[hier]); });
    },
  };
}

/** Chart einer Reihe mit Ueberschrift und Anzeige des letzten oder abgelesenen Wertes; tagtext
    beschriftet den Tag, wenn die Achse keine Daten zeigt */
export function zeitkurve(titel, { tage, werte }, text, optionen, beschreibung = titel, tagtext = datum) {
  const anzeige = el("p", { className: "ablesen" });
  const chart = new Chart(beschreibung, i => {
    anzeige.replaceChildren();
    if (!tage.length) return;
    const hier = i ?? tage.length - 1;
    anzeige.append(el("b", {}, text(werte[hier])), el("small", {}, tagtext(tage[hier])));
  });
  chart.setze(tage, [{ werte, farbe: "--linie" }], optionen);
  return [...titel ? [el("h2", {}, titel)] : [], anzeige, chart.flaeche];
}

// --- Kurse fuer Vergleich und Portfolio -----------------------------------------

/** Bereinigte Kurse einer Reihe, einmal gelesen */
export function bereinigte(reiheId) {
  if (!zustand.puffer.has(reiheId)) {
    const k = zustand.db.kurse(reiheId);
    zustand.puffer.set(reiheId, { tage: k.tage, werte: k.bereinigt });
  }
  return zustand.puffer.get(reiheId);
}

/** id der EZB-Reihe zu einem Waehrungscode oder undefined */
const ezbReihe = code => [...zustand.papiere.values()].flat()
  .find(r => r.quelle === "ezb" && r.symbol === code)?.id;

/** Bereinigte Kurse in EUR oder ein Fehler mit deutschem Text */
export function kurseEur(r) {
  const s = bereinigte(r.id);
  if (!s.tage.length || s.werte.some(w => w <= 0))
    throw new Error(`${r.name}: keine verwendbaren Kurse.`);
  if (!r.waehrung)
    throw new Error(`${r.name}: Währung unbekannt, bitte am Mac unter „Bearbeiten“ angeben.`);
  const [code] = untereinheit(r.waehrung), ezb = code === "EUR" ? null : ezbReihe(code);
  if (ezb === undefined) throw new Error(`${r.name}: EZB-Kurs für ${code} fehlt. `
    + "Bitte am Mac laden und die Datenbank neu speichern.");
  const e = inEur(s, r.waehrung, ezb === null ? null : bereinigte(ezb));
  if (!e.tage.length) throw new Error(`${r.name}: keine Kurse seit Beginn der EZB-Kurse 1999.`);
  return e;
}

export const SPANNEN = [["12", "1 Jahr"], ["36", "3 Jahre"], ["60", "5 Jahre"], ["120", "10 Jahre"],
  ["", "Gesamt"]];
export const monateAus = wahl => wahl === "" ? null : Number(wahl);
