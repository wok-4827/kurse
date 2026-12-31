// Reiter Aufmerksamkeit eines Papiers, Gegenstueck zu kurse/aufmerksamkeitsansicht.py.
// Artikel zuordnen und Abrufzahlen laden geht nur am Mac.
import { beschriftet, breiteTabelle, einheit, el, hinweis, zahlenfeld, zeitkurve, zustand } from "./bausteine.js";
import { abTag, ausschnitt, tagAus } from "./rechnen.js";
import { kursbewegung, phasen, vielfaches, WOCHEN } from "./studie.js";
import { datum, kursstellen, prozent, zahl } from "./zahlen.js";

const AB = tagAus("2015-07-01");         // frueher gibt es keine Zahlen
const AUF_EINMAL = 50;
const wahl = { sprache: "", schwelle: 2 };

export function aufmerksamkeitsseite(r, k) {
  if (r.art === "zins") throw new Error("Für Zinsreihen gibt es keine Auswertung.");
  const reihen = zustand.db.aufmerksamkeitsreihen(r.papier_id);
  if (!reihen.length) throw new Error("Zeigt, wie oft der Wikipedia-Artikel zu einem Papier gelesen wurde. "
    + "Bitte am Mac im Reiter Ereignisse unter „Aufmerksamkeit“ einen Artikel zuordnen und die Datenbank neu "
    + "speichern.");
  if (!reihen.some(x => x.sprache === wahl.sprache)) wahl.sprache = reihen[0].sprache;
  const ort = el("div");
  const zeige = () => ort.replaceChildren(...auswertung(r, { tage: k.tage, werte: k.bereinigt },
    reihen.find(x => x.sprache === wahl.sprache)));
  zeige();
  return [beschriftet("Artikel", reihen.map(x => [x.sprache, `${x.artikel} (${x.sprache})`]), wahl.sprache,
    w => { wahl.sprache = w; zeige(); }),
  zahlenfeld("Auffällig ab (Vielfaches des Üblichen)", wahl.schwelle, [1.2, 20], 1,
    w => { wahl.schwelle = w; zeige(); }), ort];
}

function auswertung(r, kurse, artikel) {
  const s = zustand.db.aufmerksamkeitswerte(artikel.id);
  if (!s.tage.length) return [hinweis("Zu diesem Artikel gibt es keine Abrufzahlen.")];
  const v = vielfaches(s), liste = phasen(s, v, wahl.schwelle).reverse();
  const auffaellig = new Set(v.tage.filter((_, i) => v.werte[i] >= wahl.schwelle));
  const sicht = abTag(kurse, s.tage[0]), ende = x => x.tage[x.tage.length - 1] ?? -Infinity;
  const zeit = [s.tage[0], Math.max(ende(s), ende(sicht))];
  const rendite = new Map(kurse.tage.map((t, i) => [t, i ? kurse.werte[i] / kurse.werte[i - 1] - 1 : NaN]));
  const titel = new Map();
  for (const e of zustand.db.ereignisse(r.papier_id)) {
    const tag = tagAus(e.datum);
    titel.set(tag, [...titel.get(tag) ?? [], e.titel]);
  }
  const zeilen = liste.map(p => [datum(p.beginn), `${p.tage} Tag${p.tage === 1 ? "" : "e"}`,
    `${zahl(p.hoechstes, 1)}-fach`, zahl(p.abrufe, 0),
    // am Wochenende bewegt sich kein Kurs
    Number.isFinite(rendite.get(p.beginn)) ? prozent(rendite.get(p.beginn), 1, true) : "–",
    titel.get(p.beginn)?.join(", ") ?? ""]);
  const tabelle = el("div");
  const zeige = anzahl => {
    const mehr = el("button", { type: "button", className: "knopf" }, "Weitere zeigen");
    mehr.onclick = () => zeige(anzahl + AUF_EINMAL);
    tabelle.replaceChildren(breiteTabelle(["Beginn", "Dauer", "Höchstens", "Abrufe", "Kurs am Tag", "Ereignis"],
      zeilen.slice(0, anzahl)), ...anzahl < zeilen.length ? [mehr] : []);
  };
  zeige(AUF_EINMAL);
  return [...sicht.tage.length
    ? zeitkurve("Kurs", sicht, w => `${zahl(w, kursstellen(w))} ${einheit(r)}`, { zeit })
    : [hinweis("Keine Kurse in diesem Zeitraum.")],
  ...zeitkurve("Abrufe je Tag (Punkte: auffällig)", s, w => zahl(w, 0),
    { zeit, punkte: s.tage.flatMap((t, i) => auffaellig.has(t) ? [i] : []) }),
  el("p", {}, text(s, v, kurse, auffaellig)), el("h2", {}, "Auffällige Tage"),
  hinweis(`Verglichen mit demselben Wochentag der letzten ${WOCHEN} Wochen`, true),
  ...zeilen.length ? [tabelle] : [hinweis("Keine auffälligen Tage.")]];
}

function text(s, v, kurse, auffaellig) {
  const texte = [`${datum(s.tage[0])} bis ${datum(s.tage[s.tage.length - 1])}.`];
  if (s.tage[0] - AB > 30)
    texte.push("Davor gibt es keine Zahlen; vielleicht hieß der Artikel anders.");
  if (!v.tage.length) texte.push("Zu wenige Abrufe, um auffällige Tage zu erkennen.");
  else {
    const [an, sonst, n] = kursbewegung(ausschnitt(kurse, v.tage[0], v.tage[v.tage.length - 1]), auffaellig);
    if (n) texte.push(`An ${n} auffälligen Handelstag${n === 1 ? "" : "en"} bewegte sich der Kurs im Schnitt um `
      + `${prozent(an)}, sonst um ${prozent(sonst)}.`);
  }
  texte.push("Oft lesen viele nach, weil der Kurs gesprungen ist. Solche Tage in der Auswertung belegen deshalb "
    + "keine Wirkung auf den Kurs. Den Anlass nennt Wikipedia nicht.");
  return texte.join(" ");
}
