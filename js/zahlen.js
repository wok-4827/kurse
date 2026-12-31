// Deutsche Zahlen und Daten, Gegenstueck zu den Formaten in kurse/charts.py.
import { alsDatum } from "./rechnen.js";

const formate = new Map();

export function zahl(wert, stellen = 2) {
  if (wert === null || wert === undefined || !Number.isFinite(wert)) return "–";
  if (!formate.has(stellen)) {
    formate.set(stellen, new Intl.NumberFormat("de-DE", {
      minimumFractionDigits: stellen, maximumFractionDigits: stellen, useGrouping: "always" }));
  }
  const text = formate.get(stellen).format(wert);
  return /[1-9]/.test(text) ? text : text.replace("-", "");       // kein "-0,00"
}

export function mitVorzeichen(wert, stellen = 2) {
  const text = zahl(wert, stellen);
  return wert > 0 && /[1-9]/.test(text) ? "+" + text : text;
}

/** Wie round() in Python: genau halbe Werte zur geraden Ziffer (38,5 -> 38). Intl rundet dagegen nach der
    kuerzesten Dezimalschreibweise; beim Rang unter 1.000 Zufallsspielern faellt das auf. */
export function runde(wert, stellen) {
  if (!Number.isFinite(wert) || Math.abs(wert) >= 1e15) return wert;
  const text = wert.toFixed(stellen);    // rechnet mit dem genauen Wert, halbe vom Nullpunkt weg
  const halb = Number.isInteger(wert * 2 ** (stellen + 1)) && Math.abs(Number(text) - wert) * 10 ** stellen > 0.499;
  return halb && Number(text.at(-1)) % 2 ? Number((Number(text) - Math.sign(wert) * 10 ** -stellen).toFixed(stellen))
    : Number(text);
}

export const prozent = (anteil, stellen = 1, vorzeichen = false) =>
  (vorzeichen ? mitVorzeichen : zahl)(runde(anteil * 100, stellen), stellen) + " %";

export function euro(wert, vorzeichen = false) {
  const w = Math.round(wert * 100) / 100;
  return `${vorzeichen && w > 0 ? "+" : ""}${zahl(w)} €`;
}

export const pWert = p => p < 0.001 ? "< 0,001" : zahl(p, 3);

/** Kleine Werte (z. B. Wechselkurse) brauchen mehr Nachkommastellen. */
export const kursstellen = wert => Math.abs(wert) >= 10 ? 2 : 4;

export function datum(tag) {
  const d = alsDatum(tag), zwei = n => String(n).padStart(2, "0");
  return `${zwei(d.getUTCDate())}.${zwei(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`;
}
