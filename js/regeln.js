// Backtests einfacher Regeln, Gegenstueck zu kurse/backtest.py. Ohne Anzeige.
// Ein Signal hat je Handelstag 1 = investiert, 0 = nicht, NaN = noch nicht bestimmbar. Es entsteht
// aus dem Schlusskurs und wird zum Schlusskurs des naechsten Handelstags umgesetzt.
import { kennzahlen, minusMonate, mittel } from "./rechnen.js";

const MINDESTENS = 1000;                 // Handelstage, damit auch 30 % ueber ein Jahr sind
const ANTEIL = 0.7;                      // erster Abschnitt der Historie

export const halten = ({ tage }) => tage.map(() => 1);

/** Investiert, solange der Kurs ueber dem Mittel der letzten n Handelstage liegt. */
export function durchschnitt({ werte }, n) {
  // Laufende Summe mit Fehlerausgleich nach Kahan wie in pandas; bei lauter gleichen Kursen ist
  // das Mittel genau dieser Kurs, sonst entschiede Rundungsrauschen
  let summe = 0, fehler = 0, gleiche = 0;
  const dazu = w => { const y = w - fehler, t = summe + y; fehler = t - summe - y; summe = t; };
  return werte.map((w, i) => {
    dazu(w);
    if (i >= n) dazu(-werte[i - n]);
    gleiche = i && w === werte[i - 1] ? gleiche + 1 : 1;
    if (i < n - 1) return NaN;
    return Number(w > (gleiche >= n ? w : summe / n));
  });
}

/** Investiert, solange der Kurs hoeher steht als vor n Monaten. */
export function momentum({ tage, werte }, n) {
  let j = -1;
  return tage.map((t, i) => {
    const davor = minusMonate(t, n);
    while (tage[j + 1] <= davor) j++;
    return j < 0 ? NaN : Number(werte[i] > werte[j]);
  });
}

/** Investiert, solange das KGV unter der Grenze liegt; ab dem ersten bekannten heisst ein
    fehlendes: nicht investiert. */
export function kgvGrenze(kgv, grenze) {
  let bekannt = false;
  return kgv.map(w => {
    bekannt ||= Number.isFinite(w);
    return bekannt ? Number(w < grenze) : NaN;
  });
}

/** Spielt ein Signal durch: {tage, werte (Start 100), investiert, handel}. kosten: Anteil je Kauf
    oder Verkauf; ab: fruehester Tag */
export function rechne({ tage, werte }, signal, kosten, ab = -Infinity) {
  if (!werte.length || werte.some(w => !(w > 0))) throw new Error("Keine verwendbaren Kurse.");
  const a = signal.findIndex((w, i) => tage[i] >= ab && !Number.isNaN(w));
  if (a < 0 || tage.length - a < MINDESTENS)
    throw new Error(`Für einen Backtest sind mindestens ${MINDESTENS} Handelstage nötig, `
      + "an denen die Regel anwendbar ist (rund 4 Jahre).");
  const aus = { tage: tage.slice(a), werte: [], investiert: [], handel: [] };
  let wert = 100, position = false;
  for (let i = a; i < tage.length; i++) {
    const vorher = position;
    position = i > a && signal[i - 1] > 0;
    if (vorher) wert *= werte[i] / werte[i - 1];
    if (position !== vorher) wert *= 1 - kosten;
    aus.werte.push(wert); aus.investiert.push(position); aus.handel.push(position !== vorher);
  }
  return aus;
}

/** [[erste, letzte Stelle]]: gesamt, erste 70 %, letzte 30 %; gerundet wie Python (halbe zur geraden) */
export function teile(tage) {
  const ende = tage.length - 1, genau = ende * ANTEIL, unten = Math.floor(genau);
  const schnitt = genau - unten === 0.5 ? unten + unten % 2 : Math.round(genau);
  return [[0, ende], [0, schnitt], [schnitt, ende]];
}

/** Kennzahlen zwischen den Stellen a und b; was am Tag a gehandelt wurde, zaehlt davor. */
export function auswerten(e, a, b) {
  const k = kennzahlen({ tage: e.tage.slice(a, b + 1), werte: e.werte.slice(a, b + 1) });
  return { rendite: k.rendite, vola: k.vola, drawdown: k.drawdown,
    handel: e.handel.slice(a + 1, b + 1).filter(Boolean).length,
    investiert: mittel(e.investiert.slice(a, b).map(Number)) };
}
