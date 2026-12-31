// Reiter Fundamental eines Papiers, Gegenstueck zu kurse/fundamentalansicht.py.
import { beschriftet, breiteTabelle, el, hinweis, tabelle, zustand, zeitkurve } from "./bausteine.js";
import { bereinige, berichtigt, KENNZAHLEN, kennzahlenJeTag, MERKMALE, staende, zahlentabelle }
  from "./geschaeftszahlen.js";
import { datum, prozent, zahl } from "./zahlen.js";

export const QUELLENNAMEN = { sec: "SEC EDGAR", csv: "CSV-Datei" };
const wahl = { kennzahl: "kgv", quartale: "", quelle: "" };

const inProzent = k => k === "marge" || k === "rendite";
const text = (k, w) => !Number.isFinite(w) ? "–" : inProzent(k) ? prozent(w) : zahl(w, 1);

export function fundamentalseite(r, k) {
  if (r.art !== "aktie") throw new Error("Geschäftszahlen gibt es nur für Papiere der Art Aktie.");
  const quellen = zustand.db.fundamentalquellen(r.papier_id);
  if (!quellen.length) throw new Error("Noch keine Geschäftszahlen. Bitte am Mac laden oder importieren "
    + "und die Datenbank neu speichern.");
  if (!quellen.includes(wahl.quelle)) wahl.quelle = quellen[0];
  const ort = el("div"), zeige = () => ort.replaceChildren(...auswertung(r, k));
  zeige();
  return [...quellen.length > 1 ? [beschriftet("Quelle", quellen.map(q => [q, QUELLENNAMEN[q]]),
    wahl.quelle, q => { wahl.quelle = q; zeige(); })] : [], ort];
}

function auswertung(r, k) {
  const roh = zustand.db.fundamentalwerte(r.papier_id, wahl.quelle);
  if (!roh.length) return [hinweis("Diese Quelle enthält keine Zahlen.")];
  const werte = bereinige(roh, zustand.db.splits(r.papier_id));
  const { reihen, hinweis: warnung } = kennzahlenJeTag(werte, k.tage, k.schluss, r.waehrung);
  const texte = warnung ? [warnung] : [];
  if (roh.some(w => ["20-F", "40-F"].includes(w.formular)) && r.waehrung === "USD") texte.push(
    "Ausländische Firma mit US-Kurs: Steht ein ADR für mehrere oder Bruchteile von Aktien, "
    + "stimmen KGV und KBV nicht.");
  const verlauf = el("div"), zahlen = el("div");
  const kurveZeigen = () => verlauf.replaceChildren(...kurve(reihen[wahl.kennzahl], k.tage));
  const zahlenZeigen = () => zahlen.replaceChildren(...zahlenteil(werte));
  kurveZeigen();
  zahlenZeigen();
  return [...aktuell(reihen, k.tage, werte), ...texte.map(t => hinweis(t, true)),
    el("h2", {}, "Verlauf"),
    beschriftet("Kennzahl", Object.entries(KENNZAHLEN), wahl.kennzahl,
      w => { wahl.kennzahl = w; kurveZeigen(); }), verlauf,
    el("h2", {}, "Geschäftszahlen"),
    beschriftet("Zeitraum", [["", "Geschäftsjahre"], ["1", "Quartale"]], wahl.quartale,
      w => { wahl.quartale = w; zahlenZeigen(); }), zahlen];
}

function aktuell(reihen, tage, werte) {
  if (!tage.length) return [hinweis("Zu diesem Papier gibt es keine Kurse.")];
  const letzter = tage.length - 1, stand = staende(werte).pop();
  const enden = [stand.gewinn, stand.gewinn_je_aktie].filter(Boolean).map(w => w.ende);
  return [...tabelle("Kennzahlen", Object.entries(KENNZAHLEN).map(([k, name]) =>
    [name, text(k, reihen[k][letzter])])),
  hinweis(`Stand ${datum(tage[letzter])}`
    + (enden.length ? `, zwölf Monate bis ${datum(Math.max(...enden))}` : ""), true)];
}

function kurve(werte, tage) {
  const k = wahl.kennzahl, erster = werte.findIndex(Number.isFinite);
  if (erster < 0) return [hinweis("Für diese Kennzahl reichen die Daten nicht.")];
  const ende = werte.findLastIndex(Number.isFinite) + 1;
  // Verlustjahre ergeben kein KGV: dort bleibt eine Luecke statt einer Verbindung
  return [...zeitkurve(null, { tage: tage.slice(erster, ende),
    werte: werte.slice(erster, ende).map(w => inProzent(k) ? w * 100 : w) },
  w => text(k, inProzent(k) ? w / 100 : w), {}, KENNZAHLEN[k]),
  hinweis("Jeder Tag nur mit den damals veröffentlichten Zahlen", true)];
}

function zahlenteil(werte) {
  const { zeilen, enden } = zahlentabelle(werte, wahl.quartale !== "");
  if (!enden.length) return [hinweis("Für diese Zeiträume gibt es keine Zahlen.")];
  const einheit = Object.fromEntries(werte.map(w => [w.merkmal, w.einheit]));
  const einzelheiten = el("p", { className: "hinweis klein", role: "status" });
  const veroeffentlicht = enden.map(e => {
    // Spaetere Berichte wiederholen Vorjahre; massgeblich ist der frueheste
    const erste = [...zeilen.values()].map(z => z.get(e)?.fassungen[0]?.bekannt).filter(x => x !== undefined);
    return erste.length ? datum(Math.min(...erste)) : "–";
  });
  const inhalt = [...zeilen].map(([m, zeile]) => {
    const je = m === "gewinn_je_aktie", als = w => je ? zahl(w) : zahl(w / 1e6, 0);
    const name = `${MERKMALE[m]} (${je ? einheit[m] : "Mio. " + einheit[m]})`;
    return [name, ...enden.map(e => {
      const z = zeile.get(e);
      if (!z) return "–";
      if (z.berechnet) return `${als(z.wert)} °`;
      if (!berichtigt(z)) return als(z.wert);
      const knopf = el("button", { type: "button", className: "imtext" }, `${als(z.wert)} *`);
      knopf.onclick = () => { einzelheiten.textContent = `${MERKMALE[m]} bis ${datum(e)}: `
        + z.fassungen.map(f => `${als(f.wert)} am ${datum(f.bekannt)}`
          + (f.formular ? ` (${f.formular})` : "")).join(", "); };
      return knopf;
    })];
  });
  return [breiteTabelle(["", ...enden.map(e => `bis ${datum(e)}`)],
    [["Veröffentlicht", ...veroeffentlicht], ...inhalt]), einzelheiten,
  hinweis("* später berichtigt, antippen zeigt alle Fassungen. "
    + (wahl.quartale ? "° berechnet aus längeren Zeiträumen. " : "") + "Je Aktie splitbereinigt. "
    + "Rendite auf das Eigenkapital am Ende des Zeitraums."
    + (wahl.quelle === "sec" ? " Bei der SEC beginnen die Zahlen frühestens 2009." : ""), true)];
}
