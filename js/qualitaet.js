// Seite Datenqualitaet, Gegenstueck zu kurse/qualitaetsansicht.py. Abhaken geht nur am Mac.
import { beschriftet, el, haken, hinweis, kopf, vergleicheNamen, zahlenfeld, zustand } from "./bausteine.js";
import { ARTEN, pruefe } from "./pruefen.js";
import { tagAus } from "./rechnen.js";
import { datum } from "./zahlen.js";

const AUF_EINMAL = 100;
const wahl = { papier: "", art: "", geprueft: false, grenze: 0.5 };
let auftrag = 0;                         // Ergebnisse aelterer Auftraege verfallen

export function qualitaetsseite(inhalt, heute) {
  kopf("Datenqualität", ["Mehr", "mehr"]);
  const papiere = [...zustand.papiere.values()].map(r => r[0]).sort(vergleicheNamen);
  if (!zustand.papiere.has(Number(wahl.papier))) wahl.papier = "";
  const ort = el("div"), puffer = new Map(), { db } = zustand;
  const kurse = id => {
    if (!puffer.has(id)) puffer.set(id, db.kurseMitSpanne(id));
    return puffer.get(id);
  };
  let ergebnis;
  const zeige = () => ort.replaceChildren(...liste(ergebnis));
  const rechne = () => {
    const nr = ++auftrag;
    ort.replaceChildren(hinweis("Wird geprüft …"));
    setTimeout(() => {                   // erst die Meldung zeichnen, dann rechnen
      if (nr !== auftrag || db !== zustand.db || !ort.isConnected) return;
      ergebnis = pruefe(zustand.papiere, kurse, id => db.vermerke(id), heute,
        wahl.papier === "" ? null : Number(wahl.papier), wahl.grenze);
      zeige();
    }, 30);
  };
  inhalt.replaceChildren(
    beschriftet("Papier", [["", "Alle Papiere"], ...papiere.map(r => [r.papier_id, r.name])], wahl.papier,
      w => { wahl.papier = w; rechne(); }),
    el("div", { className: "filter" },
      beschriftet("Art", [["", "Alle Arten"], ...Object.entries(ARTEN)], wahl.art,
        w => { wahl.art = w; if (ergebnis) zeige(); }),
      zahlenfeld("Abweichung ab (%)", wahl.grenze, [0.01, 100], 2, w => { wahl.grenze = w; rechne(); })),
    el("div", { className: "schalter" }, haken("Geprüfte anzeigen", wahl.geprueft,
      an => { wahl.geprueft = an; if (ergebnis) zeige(); })), ort);
  rechne();
}

function liste({ befunde, texte }) {
  const offen = new Map();
  for (const b of befunde) if (!b.geprueft) offen.set(b.art, (offen.get(b.art) ?? 0) + 1);
  const anzahl = [...offen.values()].reduce((a, b) => a + b, 0), abgehakt = befunde.length - anzahl;
  const zusammen = (anzahl ? `${anzahl} offen: ` + [...offen].sort((a, b) => b[1] - a[1])
    .map(([a, n]) => `${ARTEN[a]} ${n}`).join(", ") : "Keine offenen Auffälligkeiten.")
    + (abgehakt ? ` Geprüft: ${abgehakt}.` : "");
  const passend = befunde.filter(b => (!wahl.art || b.art === wahl.art) && (wahl.geprueft || !b.geprueft));
  const zeilen = el("ul", { className: "befunde" });
  const mehr = el("button", { type: "button", className: "knopf" }, "Weitere zeigen");
  let gezeigt = 0;
  mehr.onclick = () => {
    zeilen.append(...passend.slice(gezeigt, gezeigt + AUF_EINMAL).map(befund));
    gezeigt += AUF_EINMAL;
    mehr.hidden = gezeigt >= passend.length;
  };
  mehr.onclick();
  return [el("p", {}, zusammen), zeilen, mehr, el("h2", {}, "Abgleich der Quellen"),
    ...texte.length ? texte.map(t => hinweis(t, true))
      : [hinweis("Dafür braucht ein Papier mindestens zwei Reihen aus verschiedenen Quellen.", true)],
    hinweis("Es wird nichts korrigiert. Als geprüft abhaken lassen sich Befunde nur am Mac.", true)];
}

function befund(b) {
  return el("li", {}, el("b", {}, `${ARTEN[b.art]}, ${datum(tagAus(b.datum))}`),
    el("a", { href: `#papier/${b.papier_id}`, title: b.reihe }, b.papier), el("span", {}, b.text),
    ...b.geprueft ? [el("small", {}, `✓ ${b.notiz || "geprüft"}`)] : []);
}
