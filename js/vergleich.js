// Vergleich von 2 bis 8 Papieren, Gegenstueck zu kurse/vergleich.py.
import {
  bereinigte, beschriftet, breiteTabelle, el, farbfeld, haken, hinweis, kopf, kurseEur, legende,
  monateAus, SPANNEN, vergleicheNamen, zeitkurve, zustand } from "./bausteine.js";
import { Chart } from "./chart.js";
import {
  abschnitte, auf100, ausschnitt, beta, kennzahlen, korrelation, rollierendeKorrelation, varCvar,
} from "./rechnen.js";
import { datum, prozent, zahl } from "./zahlen.js";

const HOECHSTENS = 8;                    // so viele unterscheidbare Farben gibt es

const wahl = { plaetze: new Map(), waehrung: "original", spanne: "", markt: "", log: false };

export function vergleichseite(inhalt) {
  kopf("Vergleich");
  const alle = [...zustand.papiere.values()].map(r => r[0]).sort(vergleicheNamen);
  for (const p of wahl.plaetze.keys()) if (!zustand.papiere.has(p)) wahl.plaetze.delete(p);
  const maerkte = alle.filter(r => r.art !== "zins")
    .sort((a, b) => (a.art !== "index") - (b.art !== "index") || vergleicheNamen(a, b));
  if (!maerkte.some(r => String(r.papier_id) === wahl.markt))
    wahl.markt = String(maerkte[0]?.papier_id ?? "");
  const ort = el("div"), summe = el("summary");
  const rechne = () => {
    summe.textContent = `Papiere wählen (${wahl.plaetze.size} von höchstens ${HOECHSTENS})`;
    for (const feld of liste.querySelectorAll("input"))
      feld.disabled = !feld.checked && wahl.plaetze.size >= HOECHSTENS;
    ort.replaceChildren(...ergebnis(alle.filter(r => wahl.plaetze.has(r.papier_id))));
  };
  const liste = el("div", { className: "wahlliste" }, ...alle.map(r =>
    haken(r.name, wahl.plaetze.has(r.papier_id), an => {
      if (an) {                          // kleinste freie Farbe; sie bleibt beim Umwaehlen
        const belegt = new Set(wahl.plaetze.values());
        wahl.plaetze.set(r.papier_id, [1, 2, 3, 4, 5, 6, 7, 8].find(i => !belegt.has(i)));
      } else wahl.plaetze.delete(r.papier_id);
      rechne();
    })));
  const setze = name => w => { wahl[name] = w; rechne(); };
  inhalt.replaceChildren(el("details", { open: wahl.plaetze.size < 2 }, summe, liste),
    el("div", { className: "filter" },
      beschriftet("Währung", [["original", "Original"], ["eur", "EUR"]], wahl.waehrung, setze("waehrung")),
      beschriftet("Zeitraum", SPANNEN, wahl.spanne, setze("spanne")),
      beschriftet("Beta gegenüber", maerkte.map(r => [r.papier_id, r.name]), wahl.markt, setze("markt"))),
    ort);
  rechne();
}

/** Kurse in der gewaehlten Waehrung oder ein Fehler mit deutschem Text */
function kurse(r, hinweise) {
  const s = bereinigte(r.id);
  if (!s.tage.length || s.werte.some(w => w <= 0))
    throw new Error(`${r.name}: keine verwendbaren Kurse.`);
  if (wahl.waehrung === "original") return s;
  if (r.quelle === "ezb") {
    hinweise.push(`${r.name} ist ein Kurs je EUR und wird nicht umgerechnet.`);
    return s;
  }
  return kurseEur(r);
}

function ergebnis(papiere) {
  if (papiere.length < 2) return [hinweis("Wähle oben zwei oder mehr Papiere.")];
  const hinweise = [], werte = new Map(), zinsen = new Map();
  const arten = new Map(papiere.map(r => [r.papier_id, r.art]));
  for (const r of papiere) {
    if (r.art === "zins") {
      if (bereinigte(r.id).tage.length) zinsen.set(r.papier_id, bereinigte(r.id));
      continue;
    }
    try {
      werte.set(r.papier_id, kurse(r, hinweise));
    } catch (e) {
      hinweise.push(e.message);
    }
  }
  if (zinsen.size) hinweise.push(
    "Zinsreihen erscheinen nur in der Korrelation (Veränderung in Prozentpunkten).");
  const verwendet = papiere.filter(r => werte.has(r.papier_id));
  const waehrungen = [...new Set(verwendet.map(r => r.waehrung).filter(Boolean))].sort();
  if (wahl.waehrung === "original" && waehrungen.length > 1) hinweise.push(
    `Verschiedene Währungen (${waehrungen.join(", ")}): Wechselkurse sind nur bei „EUR“ berücksichtigt.`);
  if (verwendet.length > 1 && verwendet.some(r => r.art === "index")) hinweise.push(
    "Indizes: Manche enthalten Dividenden (DAX), andere nicht (S&P 500 als ^GSPC). "
    + "Das verzerrt die Renditen.");
  const texte = () => hinweise.map(h => hinweis(h, true));
  if (werte.size + zinsen.size < 2)
    return [hinweis("Es bleiben weniger als zwei vergleichbare Papiere übrig."), ...texte()];
  let teile, von, bis;
  try {
    ({ teile, von, bis } = abschnitte(werte.size ? werte : zinsen, monateAus(wahl.spanne)));
  } catch (e) {
    return [hinweis("Die gewählten Papiere haben keinen gemeinsamen Zeitraum."), ...texte()];
  }
  if (!werte.size) teile = new Map();
  const namen = new Map(papiere.map(r => [r.papier_id, r.name]));
  const fuerKorrelation = new Map(teile);
  for (const [p, s] of zinsen) fuerKorrelation.set(p, ausschnitt(s, von, bis));
  return [hinweis(`${datum(von)} bis ${datum(bis)}, Start bei 100`, true),
    ...teile.size ? verlauf(teile, namen) : [], ...texte(),
    ...teile.size ? kennzahlentabelle(teile, namen, von, bis) : [],
    ...korrelationsteil(fuerKorrelation, arten, namen)];
}

const farbe = p => `--f${wahl.plaetze.get(p)}`;

function verlauf(teile, namen) {
  const { tage, werte } = auf100(teile);
  const linien = [...werte].map(([p, w]) => ({ name: namen.get(p), farbe: farbe(p), werte: w }));
  const l = legende(tage, linien, w => zahl(w, 1));
  const chart = new Chart(`Vergleich: ${linien.map(x => x.name).join(", ")}`, i => l.zeige(i));
  const zeichne = () => chart.setze(tage, linien, { log: wahl.log });
  zeichne();
  return [l.element, chart.flaeche, el("div", { className: "schalter" },
    haken("Logarithmisch", wahl.log, an => { wahl.log = an; zeichne(); }))];
}

function kennzahlentabelle(teile, namen, von, bis) {
  const r = zustand.papiere.get(Number(wahl.markt))?.[0];
  let markt = null;
  try {
    if (r) markt = ausschnitt(kurse(r, []), von, bis);
  } catch { /* ohne Marktkurse bleibt Beta leer */ }
  const oder = (rechnen, leer) => { try { return rechnen(); } catch { return leer; } };
  const zeilen = [...teile].map(([p, s]) => [
    el("span", {}, farbfeld(farbe(p)), namen.get(p)),
    ...oder(() => {
      const k = kennzahlen(s);
      return [prozent(k.rendite), prozent(k.vola), zahl(k.sharpe), prozent(k.drawdown)];
    }, ["–", "–", "–", "–"]),
    ...oder(() => varCvar(s, 0.95).map(w => prozent(w, 2)), ["–", "–"]),
    oder(() => zahl(beta(ausschnitt(s, von, Infinity), markt)), "–")]);
  return [el("h2", {}, "Kennzahlen"), breiteTabelle(["Papier", "Rendite p.a.", "Volatilität p.a.",
    "Sharpe (Zins 0)", "Max. Drawdown", "VaR 95 %", "CVaR 95 %", "Beta"], zeilen)];
}

function korrelationsteil(reihen, arten, namen) {
  const titel = el("h2", {}, "Korrelation");
  let k;
  try {
    k = korrelation(reihen, arten);
  } catch (e) {
    return [titel, hinweis("Für die Korrelation sind mindestens 30 gemeinsame Wochen nötig.")];
  }
  const ids = [...reihen.keys()];
  const matrix = el("table", { className: "matrix" },
    el("tr", {}, el("td"), ...ids.map((_, i) => el("th", { scope: "col" }, String(i + 1)))),
    ...ids.map((p, i) => el("tr", {},
      el("th", { scope: "row" }, `${i + 1} ${namen.get(p)}`),
      ...ids.map((q, j) => {
        const w = k.matrix[i][j], zelle = el("td", {}, zahl(w));
        zelle.setAttribute("aria-label", `${namen.get(p)} und ${namen.get(q)}: ${zahl(w)}`);
        if (Number.isFinite(w)) {
          zelle.style.background =
            `color-mix(in srgb, var(${w >= 0 ? "--f1" : "--f8"}) ${Math.abs(w) * 100}%, var(--neutral))`;
          if (Math.abs(w) > 0.8) zelle.className = "stark";
        }
        return zelle;
      }))));
  const verlaufsteil = [];
  if (ids.length === 2) {
    const v = rollierendeKorrelation(reihen, arten);
    verlaufsteil.push(...v.tage.length
      ? zeitkurve("Korrelation über jeweils 52 Wochen", v, w => zahl(w), { wert: [-1, 1] })
      : [hinweis("Für den Verlauf sind mehr als 52 Wochen nötig.")]);
  }
  return [titel, el("div", { className: "breit" }, matrix),
    hinweis(`Wochenveränderungen, ${zahl(k.anzahl, 0)} Wochen. Von -1 (gegenläufig, rot) über 0 `
      + "(kein Zusammenhang) bis 1 (gleichläufig, blau). Kein Nachweis einer Ursache."
      + (ids.length === 2 ? "" : " Bei genau zwei Papieren erscheint der Verlauf."), true),
    ...verlaufsteil];
}
