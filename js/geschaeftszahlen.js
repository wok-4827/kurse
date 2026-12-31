// Geschaeftszahlen auswerten, Gegenstueck zu kurse/fundamental.py. Ohne Anzeige.
// Ein Wert ist {merkmal, beginn, ende, einheit, bekannt, wert, formular}; beginn, ende und bekannt
// sind Tage seit 1970, beginn ist null bei Stichtagswerten.
import { stelleAb, untereinheit } from "./rechnen.js";

export const MERKMALE = { umsatz: "Umsatz", gewinn: "Gewinn", gewinn_je_aktie: "Gewinn je Aktie",
  cashflow: "Operativer Cashflow", eigenkapital: "Eigenkapital", bilanzsumme: "Bilanzsumme",
  aktien: "Ausstehende Aktien" };
export const KENNZAHLEN = { kgv: "KGV", kbv: "KBV", marge: "Nettomarge", rendite: "Eigenkapitalrendite" };
const STICHTAG = ["eigenkapital", "bilanzsumme", "aktien"];
const VERALTET_TAGE = 550;               // aeltere Berichte ergeben keine Kennzahl mehr
const PASSEND_TAGE = 300;                // so weit duerfen kombinierte Zahlen auseinanderliegen

/** 3, 6, 9 oder 12, sonst null. Geschaeftsjahre haben 52 oder 53 Wochen. */
const monate = (beginn, ende) =>
  [3, 6, 9, 12].find(m => Math.abs(ende - beginn + 1 - m * 30.4) <= 10) ?? null;
const nahe = (a, b, tage = 10) => Math.abs(a - b) <= tage;

/** Angaben je Aktie und Aktienzahlen auf den heutigen Bestand; splits: [{tag, faktor}] */
export function bereinige(werte, splits) {
  return werte.map(w => {
    if (w.merkmal !== "gewinn_je_aktie" && w.merkmal !== "aktien") return w;
    const f = splits.filter(s => s.tag > w.bekannt).reduce((p, s) => p * s.faktor, 1);
    return { ...w, wert: w.merkmal === "aktien" ? w.wert * f : w.wert / f };
  });
}

/** {wert, ende} der letzten zwoelf Monate oder null. perioden: [{beginn, ende, wert}]
    Jahr + laufendes Jahr bis heute - derselbe Abschnitt des Vorjahres. */
export function zwoelfMonate(perioden) {
  const jahre = perioden.filter(p => monate(p.beginn, p.ende) === 12);
  const enden = [...new Set(perioden.map(p => p.ende))].sort((a, b) => b - a);
  const geordnet = [...perioden].sort((a, b) => a.beginn - b.beginn || a.ende - b.ende);
  for (const ende of enden) {
    if (!nahe(ende, enden[0], PASSEND_TAGE)) return null;  // lieber keine Zahl als eine ueberholte
    const ganz = jahre.find(p => p.ende === ende);
    if (ganz) return { wert: ganz.wert, ende };
    for (const p of geordnet) {
      if (p.ende !== ende) continue;
      const jahr = jahre.find(j => p.beginn - j.ende > 0 && p.beginn - j.ende <= 7);
      const davor = perioden.find(v => nahe(v.beginn, p.beginn - 365) && nahe(v.ende, ende - 365));
      if (jahr && davor) return { wert: jahr.wert + p.wert - davor.wert, ende };
    }
  }
  return null;
}

/** Je Veroeffentlichungstag der damalige Wissensstand: [{tag, merkmal: {wert, ende} oder null}] */
export function staende(werte) {
  const nachTag = new Map(), bekannt = new Map(), liste = [];
  for (const w of werte) {
    if (!nachTag.has(w.bekannt)) nachTag.set(w.bekannt, []);
    nachTag.get(w.bekannt).push(w);
  }
  let zeile = {};
  for (const tag of [...nachTag.keys()].sort((a, b) => a - b)) {
    zeile = { ...zeile, tag };
    const neu = nachTag.get(tag);
    for (const w of neu) {
      if (!bekannt.has(w.merkmal)) bekannt.set(w.merkmal, new Map());
      bekannt.get(w.merkmal).set(`${w.beginn}|${w.ende}`, w);
    }
    for (const m of new Set(neu.map(w => w.merkmal))) {
      const p = [...bekannt.get(m).values()];
      zeile[m] = STICHTAG.includes(m) ? p.reduce((a, b) => b.ende > a.ende ? b : a) : zwoelfMonate(p);
    }
    liste.push(zeile);
  }
  return liste;
}

/** {reihen: {kgv: [...], ...} je Handelstag, hinweis}. Ein Bericht zaehlt erst ab dem Tag nach der
    Veroeffentlichung. werte: bereinigt; schluss: splitbereinigte Schlusskurse */
export function kennzahlenJeTag(werte, tage, schluss, waehrung) {
  const reihen = Object.fromEntries(Object.keys(KENNZAHLEN).map(k => [k, tage.map(() => NaN)]));
  if (!werte.length || !tage.length) return { reihen, hinweis: null };
  const st = staende(werte), beginn = st.map(s => s.tag);
  const [basis, teiler] = untereinheit(waehrung);
  const einheit = Object.fromEntries(werte.map(w => [w.merkmal, w.einheit]));
  const berichtet = einheit.eigenkapital || (einheit.gewinn_je_aktie ?? "").replace(/\/Aktie$/, "");
  const gleicheWaehrung = basis === berichtet;
  tage.forEach((tag, i) => {
    const stand = st[stelleAb(beginn, tag) - 1];
    if (!stand) return;
    const frisch = m => stand[m] && tag - stand[m].ende <= VERALTET_TAGE ? stand[m].wert : NaN;
    const positiv = w => w > 0 ? w : NaN;
    const gewinn = frisch("gewinn"), eigen = positiv(frisch("eigenkapital"));
    if (stand.gewinn?.ende === stand.umsatz?.ende)
      reihen.marge[i] = gewinn / positiv(frisch("umsatz"));
    if (stand.gewinn && stand.eigenkapital
        && nahe(stand.gewinn.ende, stand.eigenkapital.ende, PASSEND_TAGE))
      reihen.rendite[i] = gewinn / eigen;
    if (!gleicheWaehrung) return;
    const kurs = schluss[i] / teiler;
    reihen.kgv[i] = kurs / positiv(frisch("gewinn_je_aktie"));
    reihen.kbv[i] = kurs * frisch("aktien") / eigen;
  });
  return { reihen, hinweis: gleicheWaehrung ? null
    : `KGV und KBV nicht berechnet: Kurs in ${basis || "unbekannter Währung"}, `
      + `Bericht in ${berichtet || "unbekannter Währung"}.` };
}

/** {zeilen: Map(merkmal -> Map(ende -> {wert, berechnet, fassungen})), enden: neueste zuerst} */
export function zahlentabelle(werte, quartale) {
  const alle = new Map(), zeilen = new Map(), enden = new Set(), laenge = quartale ? 3 : 12;
  for (const w of [...werte].sort((a, b) => a.bekannt - b.bekannt)) {
    if (!alle.has(w.merkmal)) alle.set(w.merkmal, new Map());
    const perioden = alle.get(w.merkmal), schluessel = `${w.beginn}|${w.ende}`;
    if (!perioden.has(schluessel))
      perioden.set(schluessel, { beginn: w.beginn, ende: w.ende, fassungen: [] });
    perioden.get(schluessel).fassungen.push(w);
  }
  const neueste = p => p.fassungen[p.fassungen.length - 1].wert;
  const zelle = p => ({ wert: neueste(p), berechnet: false, fassungen: p.fassungen });
  for (const m of Object.keys(MERKMALE)) {
    if (STICHTAG.includes(m) || !alle.has(m)) continue;
    const perioden = [...alle.get(m).values()], zeile = new Map();
    for (const p of perioden) if (monate(p.beginn, p.ende) === laenge) zeile.set(p.ende, zelle(p));
    if (quartale) for (const p of perioden) {              // z. B. viertes Quartal = Jahr - neun Monate
      if (zeile.has(p.ende) || monate(p.beginn, p.ende) === 3) continue;
      const kurz = perioden.find(x => x.beginn === p.beginn
        && monate(x.beginn, x.ende) === monate(p.beginn, p.ende) - 3);
      if (kurz) zeile.set(p.ende, { wert: neueste(p) - neueste(kurz), berechnet: true, fassungen: [] });
    }
    for (const e of zeile.keys()) enden.add(e);
    zeilen.set(m, zeile);
  }
  for (const m of ["eigenkapital", "bilanzsumme"]) if (alle.has(m)) zeilen.set(m,
    new Map([...alle.get(m).values()].filter(p => enden.has(p.ende)).map(p => [p.ende, zelle(p)])));
  return { zeilen, enden: [...enden].sort((a, b) => b - a) };
}

/** Wurde der Wert spaeter um mehr als eine Rundung geaendert? */
export function berichtigt({ fassungen }) {
  const w = fassungen.map(f => f.wert);
  return w.length > 1 && Math.max(...w) - Math.min(...w) > 0.005 * Math.max(...w.map(Math.abs));
}
