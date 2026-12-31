// Wirtschaftsdaten, Gegenstueck zu kurse/wirtschaft.py und kurse/wirtschaftsansicht.py.
import { beschriftet, breiteTabelle, einheit, el, hinweis, kopf, legende, vergleicheNamen, zeitkurve,
  zustand } from "./bausteine.js";
import { Chart } from "./chart.js";
import { abTag, alsDatum, minusMonate, tagAus } from "./rechnen.js";
import { datum, kursstellen, zahl } from "./zahlen.js";

const MERKMALE = { inflation: "Inflation (gegenüber Vorjahr)", arbeitslos: "Arbeitslosenquote",
  bip: "Reales BIP (gegenüber Vorjahr)", leitzins: "Leitzins" };
const REGIONEN = { US: ["USA", "--f1"], DE: ["Deutschland", "--f2"], EA: ["Euroraum", "--f3"] };
// Merkmal, Region, Quelle, Code; wie REIHEN in kurse/wirtschaft.py
export const REIHEN = [
  ["inflation", "US", "fred", "CPIAUCNS"],
  ["inflation", "DE", "eurostat", "prc_hicp_minr?coicop18=TOTAL&unit=RCH_A&geo=DE"],
  ["inflation", "EA", "eurostat", "prc_hicp_minr?coicop18=TOTAL&unit=RCH_A&geo=EA"],
  ["arbeitslos", "US", "fred", "UNRATE"],
  ["arbeitslos", "DE", "eurostat", "une_rt_m?s_adj=SA&age=TOTAL&sex=T&unit=PC_ACT&geo=DE"],
  ["arbeitslos", "EA", "eurostat", "une_rt_m?s_adj=SA&age=TOTAL&sex=T&unit=PC_ACT&geo=EA21"],
  ["bip", "US", "fred", "GDPC1"],
  ["bip", "DE", "eurostat", "namq_10_gdp?s_adj=SCA&na_item=B1GQ&unit=CLV_PCH_SM&geo=DE"],
  ["bip", "EA", "eurostat", "namq_10_gdp?s_adj=SCA&na_item=B1GQ&unit=CLV_PCH_SM&geo=EA"],
  ["leitzins", "US", "fred", "DFF"],
  ["leitzins", "EA", "fred", "ECBDFR"],
];
const SPANNEN = [["60", "5 Jahre"], ["120", "10 Jahre"], ["360", "30 Jahre"], ["", "Max"]];
const wahl = { merkmal: "inflation", erste: "", spanne: "120", papier: null };

/** Letzte oder erste Fassung eines Zeitraums; f: Map(bekannt_am -> wert), nach Datum sortiert */
const fassung = (f, erste) => [...f.values()][erste ? 0 : f.size - 1];

/** {tage, spalten: Map(region -> [...])}: alle Regionen ueber dieselben Zeitraeume.
    daten: Map(region -> {werte}); fuellen: bis zum naechsten Wert gilt der letzte */
export function verlauf(daten, erste, fuellen, monate) {
  const je = new Map([...daten].map(([region, r]) =>
    [region, new Map([...r.werte].map(([p, f]) => [tagAus(p), fassung(f, erste)]))]));
  let tage = [...new Set([...je.values()].flatMap(m => [...m.keys()]))].sort((a, b) => a - b);
  const spalten = new Map([...je].map(([region, m]) => {
    let davor = NaN;
    return [region, tage.map(t => davor = m.get(t) ?? (fuellen ? davor : NaN))];
  }));
  if (monate !== null && tage.length) {
    const ab = minusMonate(tage[tage.length - 1], monate), i = tage.findIndex(t => t >= ab);
    tage = tage.slice(i);
    for (const [region, s] of spalten) spalten.set(region, s.slice(i));
  }
  return { tage, spalten };
}

export function zeitraum(merkmal, periode) {
  const tag = tagAus(periode), d = alsDatum(tag), monat = d.getUTCMonth() + 1;
  if (merkmal === "bip") return `${Math.ceil(monat / 3)}. Quartal ${d.getUTCFullYear()}`;
  return merkmal === "leitzins" ? datum(tag) : datum(tag).slice(3).replace(".", "/");
}

/** So oft war bis zu diesem Tag der 20. eines Monats, an dem die US-Staende abgefragt werden. */
function stichtage(tag) {
  const d = alsDatum(tag);
  return d.getUTCFullYear() * 12 + d.getUTCMonth() + (d.getUTCDate() >= 20 ? 1 : 0);
}

/** Fehlen noch fruehere Staende der USA? Bis zu 11 holt das normale Aktualisieren nach. */
export function vergangenheitOffen(alle, heute) {
  return REIHEN.filter(([m, region]) => region === "US" && m !== "leitzins").some(([, , quelle, code]) => {
    const bis = alle.find(r => r.quelle === quelle && r.code === code)?.geladen_am;
    return !bis || stichtage(heute - 1) - stichtage(tagAus(bis)) >= 12;
  });
}

export function wirtschaftsseite(inhalt, heute) {
  kopf("Wirtschaft", ["Mehr", "mehr"]);
  const alle = zustand.db.wirtschaft();
  if (!alle.length) return inhalt.replaceChildren(hinweis("Noch keine Wirtschaftsdaten. Bitte am Mac im "
    + "Reiter Wirtschaft laden und die Datenbank neu speichern."));
  const papiere = [...zustand.papiere.values()].map(r => r[0]).sort(vergleicheNamen);
  wahl.papier ??= String(zustand.reihe?.papier_id ?? "");
  if (!zustand.papiere.has(Number(wahl.papier))) wahl.papier = "";
  const ort = el("div"), zeige = () => ort.replaceChildren(...ansicht(alle, heute));
  const setze = name => w => { wahl[name] = w; zeige(); };
  inhalt.replaceChildren(
    beschriftet("Größe", Object.entries(MERKMALE), wahl.merkmal, setze("merkmal")),
    el("div", { className: "filter" },
      beschriftet("Fassung", [["", "Heutiger Stand"], ["1", "Erste Meldung"]], wahl.erste, setze("erste")),
      beschriftet("Zeitraum", SPANNEN, wahl.spanne, setze("spanne"))),
    beschriftet("Papier darunter", [["", "keines"], ...papiere.map(r => [r.papier_id, r.name])],
      wahl.papier, setze("papier")), ort);
  zeige();
}

function ansicht(alle, heute) {
  const { merkmal } = wahl, erste = wahl.erste !== "", daten = new Map();
  for (const [m, region, quelle, code] of REIHEN) {
    const r = m === merkmal && alle.find(x => x.quelle === quelle && x.code === code);
    if (r && r.werte.size) daten.set(region, r);
  }
  if (!daten.size) return [hinweis("Zu dieser Größe liegen keine Daten vor.")];
  const stellen = merkmal === "leitzins" ? 2 : 1, text = w => Number.isFinite(w) ? `${zahl(w, stellen)} %` : "–";
  const { tage, spalten } = verlauf(daten, erste, merkmal === "leitzins",
    wahl.spanne === "" ? null : Number(wahl.spanne));
  const linien = [...spalten].map(([region, werte]) =>
    ({ name: REGIONEN[region][0], farbe: REGIONEN[region][1], werte }));
  const r = zustand.papiere.get(Number(wahl.papier))?.[0];
  let s = { tage: [], werte: [] };
  if (r) {
    const k = zustand.db.kurse(r.id);
    s = abTag({ tage: k.tage, werte: k.schluss }, tage[0]);
  }
  const zeit = [tage[0], Math.max(tage[tage.length - 1], s.tage[s.tage.length - 1] ?? -Infinity)];
  const l = legende(tage, linien, text);
  const chart = new Chart(`${MERKMALE[merkmal]} in Prozent`, i => l.zeige(i));
  chart.setze(tage, linien, { zeit });
  const texte = [];
  if (merkmal === "leitzins") texte.push("USA: tatsächlicher Tagesgeldsatz (Fed Funds). Euroraum, auch für "
    + "Deutschland: Einlagensatz der EZB.");
  else if (erste) {
    texte.push("Für Deutschland und den Euroraum sind frühere Stände unbekannt, dort gilt der erste "
      + "geladene. USA: Stand am 20. jedes Monats, ab 1997.");
    if (vergangenheitOffen(alle, heute))
      texte.push("Die Vergangenheit der USA ist noch nicht vollständig geladen.");
  }
  return [l.element, chart.flaeche, ...texte.map(t => hinweis(t, true)),
    ...!r ? [] : s.tage.length
      ? zeitkurve(r.name, s, w => `${zahl(w, r.art === "zins" ? 2 : kursstellen(w))} ${einheit(r)}`, { zeit })
      : [hinweis(`${r.name}: keine Kurse in diesem Zeitraum`)],
    el("h2", {}, "Neueste Werte"),
    breiteTabelle(["Reihe", "Zeitraum", "Wert", "Davor", "Zuerst gemeldet", "Bekannt spätestens"],
      [...daten.values()].map(x => {
        const [davor, letzte] = [undefined, ...x.werte.keys()].slice(-2), f = x.werte.get(letzte);
        const bekannt = [...f.keys()][0];
        return [x.name, zeitraum(merkmal, letzte), text(fassung(f, false)),
          davor === undefined ? "–" : text(fassung(x.werte.get(davor), false)),
          bekannt ? text(fassung(f, true)) : "unbekannt", bekannt ? datum(tagAus(bekannt)) : "unbekannt"];
      }))];
}
