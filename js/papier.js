// Seite eines Papiers: Uebersicht, Renditen und Risiko, Rollierend; die uebrigen Reiter haben
// eigene Dateien.
import { aufmerksamkeitsseite } from "./aufmerksamkeit.js";
import { backtestseite } from "./backtest.js";
import { auswahl, beschriftet, einheit, el, haken, hinweis, kopf, tabelle, zeitkurve, zustand } from "./bausteine.js";
import { Balken, Chart, ereignisstellen } from "./chart.js";
import { ereignisseite } from "./ereignisse.js";
import { fundamentalseite } from "./fundamental.js";
import { modellseite } from "./modelle.js";
import {
  abTag, drawdown, histogramm, jahresrenditen, kennzahlen, minusMonate, renditen, rollierend, tagAus,
  varCvar } from "./rechnen.js";
import { datum, kursstellen, prozent, zahl } from "./zahlen.js";

const ZEITRAEUME = [["1 M", 1], ["6 M", 6], ["1 J", 12], ["5 J", 60], ["10 J", 120], ["Max", null]];
/** [Name in der Adresse und der Hilfeseite, Beschriftung, Inhalt] */
export const REITER = [["uebersicht", "Übersicht", uebersicht], ["renditen", "Renditen", renditenseite],
  ["rollierend", "Rollierend", rollierendseite], ["fundamental", "Fundamental", fundamentalseite],
  ["modelle", "Modelle", modellseite], ["backtest", "Backtest", backtestseite],
  ["ereignisse", "Ereignisse", ereignisseite], ["aufmerksamkeit", "Aufmerksamkeit", aufmerksamkeitsseite]];
const FENSTER = [["91", "3 Monate"], ["365", "1 Jahr"], ["1096", "3 Jahre"]];
const GROESSEN = { rendite: "Rendite", vola: "Volatilität p.a.", sharpe: "Sharpe (Zins 0)" };

const wahl = { groesse: "rendite", fenster: "365" };       // bleibt beim Wechsel des Papiers

export function papierseite(inhalt, reihen, reiter) {
  kopf(reihen[0].name, ["Liste", ""]);
  const offen = REITER.find(r => r[0] === reiter) ?? REITER[0];
  const ort = el("div"), papierId = reihen[0].papier_id;
  const zeige = r => {
    const k = zustand.db.kurse(r.id);
    k.hatDividenden = k.schluss.some((w, i) => w !== k.bereinigt[i]);
    ort.replaceChildren();
    try {
      ort.append(...offen[2](r, k));
    } catch (e) {
      ort.replaceChildren(hinweis(e.message));
    }
  };
  if (zustand.reihe?.papier_id !== papierId) zustand.reihe = reihen[0];
  const leiste = el("nav", { className: "reiter", "aria-label": "Auswertungen" },
    ...REITER.map(([id, name]) => {
      const knopf = el("button", { type: "button", "aria-pressed": id === offen[0] }, name);
      // ersetzen statt anhaengen: "zurueck" soll zur Liste fuehren, nicht zum vorigen Reiter
      knopf.onclick = () => location.replace(`#papier/${papierId}/${id}`);
      return knopf;
    }));
  inhalt.replaceChildren(leiste);
  if (reihen.length > 1) inhalt.append(auswahl("Reihe", reihen.map(r =>
    [r.id, [`${r.quelle}:${r.symbol}`, r.boerse, r.waehrung].filter(Boolean).join(" · ")]),
  zustand.reihe.id, id => {
    zustand.reihe = reihen.find(r => String(r.id) === id);
    zeige(zustand.reihe);
  }));
  inhalt.append(ort);
  zeige(reihen.find(r => r.id === zustand.reihe.id));
  const gewaehlt = leiste.querySelector("[aria-pressed=true]");  // passen nicht alle: diesen zeigen
  leiste.scrollLeft = gewaehlt.offsetLeft - (leiste.clientWidth - gewaehlt.offsetWidth) / 2;
}

// --- Uebersicht -------------------------------------------------------------------

function uebersicht(r, k) {
  const n = k.tage.length;
  return [...kurschart(r, k),
    ...tabelle("Stammdaten", [
      ["Art", r.art[0].toUpperCase() + r.art.slice(1)], ["ISIN", r.isin], ["WKN", r.wkn],
      ["Börse", r.boerse], ["Quelle", `${r.quelle}:${r.symbol}`], ["Währung", r.waehrung],
      ["Historie", n ? `ab ${datum(k.tage[0])}, ${zahl(n, 0)} Tage` : "keine Kurse"]]),
    ...kennzahlentabelle(r, k)];
}

function kennzahlentabelle(r, k) {
  if (r.art === "zins") return [el("h2", {}, "Kennzahlen"), hinweis("Für Zinsreihen nicht sinnvoll")];
  try {
    const w = kennzahlen({ tage: k.tage, werte: k.bereinigt });
    return [...tabelle("Kennzahlen", [
      ["Jahre", zahl(w.jahre)], ["Rendite p.a.", prozent(w.rendite)],
      ["Volatilität p.a.", prozent(w.vola)], ["Sharpe (Zins 0)", zahl(w.sharpe)],
      ["Max. Drawdown", prozent(w.drawdown)], ["Tief am", datum(w.tiefAm)],
      ["Schiefe", zahl(w.schiefe)], ["Exzess-Kurtosis", zahl(w.kurtosis)]]),
    hinweis("Gesamte Historie" + (k.hatDividenden ? ", dividendenbereinigt" : ""), true)];
  } catch (e) {
    return [el("h2", {}, "Kennzahlen"), hinweis(e.message)];
  }
}

function kurschart(r, k) {
  const anzeige = el("p", { className: "ablesen" });
  let sicht, stellen = new Map(), ereignisse = null;
  const wert = i => `${zahl(sicht.werte[i], r.art === "zins" ? 2 : kursstellen(sicht.werte[i]))} ${einheit(r)}`;
  const chart = new Chart(`Kursverlauf ${r.name}`, i => {
    anzeige.replaceChildren();
    if (!sicht.tage.length) return;
    const hier = i ?? sicht.tage.length - 1;
    const zusatz = i === null ? "" : stellen.get(i)?.join(", ");
    anzeige.append(el("b", {}, wert(hier)),
      el("small", {}, datum(sicht.tage[hier]) + (zusatz ? ` · ${zusatz}` : "")));
  });
  const positiv = k.schluss.length > 0 && k.schluss.every(w => w > 0)
    && k.bereinigt.every(w => w > 0);
  const knoepfe = ZEITRAEUME.map(([name]) => {
    const knopf = el("button", { type: "button" }, name);
    knopf.onclick = () => { zustand.zeitraum = name; zeichne(); };
    return knopf;
  });
  const schalter = (text, name, moeglich = true) =>
    haken(text, zustand[name], an => { zustand[name] = an; zeichne(); }, moeglich);
  function zeichne() {
    const monate = ZEITRAEUME.find(z => z[0] === zustand.zeitraum)[1];
    sicht = { tage: k.tage, werte: zustand.bereinigt && k.hatDividenden ? k.bereinigt : k.schluss };
    if (monate !== null && k.tage.length)
      sicht = abTag(sicht, minusMonate(k.tage[k.tage.length - 1], monate));
    if (zustand.ereignisse) ereignisse ??= zustand.db.ereignisse(r.papier_id)
      .map(e => ({ tag: tagAus(e.datum), titel: e.titel }));
    stellen = zustand.ereignisse ? ereignisstellen(sicht.tage, ereignisse) : new Map();
    knoepfe.forEach((b, i) => b.setAttribute("aria-pressed", ZEITRAEUME[i][0] === zustand.zeitraum));
    chart.setze(sicht.tage, [{ werte: sicht.werte, farbe: "--linie" }],
      { log: zustand.log && positiv, punkte: [...stellen.keys()] });
  }
  zeichne();
  return [anzeige, chart.flaeche, el("div", { className: "zeitraeume" }, ...knoepfe),
    el("div", { className: "schalter" }, schalter("Logarithmisch", "log", positiv),
      schalter("Dividendenbereinigt", "bereinigt", k.hatDividenden),
      schalter("Ereignisse", "ereignisse"))];
}

// --- Renditen und Risiko ------------------------------------------------------------

function renditenseite(r, k) {
  if (r.art === "zins") throw new Error("Für Zinsreihen nicht sinnvoll.");
  const s = { tage: k.tage, werte: k.bereinigt };
  const risiko = [0.95, 0.99].map(n => [n, ...varCvar(s, n)]);
  const h = histogramm(renditen(s.werte)), anzeige = el("p", { className: "ablesen einzeilig" });
  const balken = new Balken("Verteilung der Tagesrenditen", h,
    risiko.map(([n, v]) => [`VaR ${Math.round(n * 100)} %`, -v * 100]), i => {
      anzeige.textContent = i === null ? "Tagesrendite in %, gesamte Historie"
        : `${zahl(h.kanten[i])} % bis ${zahl(h.kanten[i + 1])} %: ${zahl(h.anzahl[i], 0)} Tage`;
    });
  const jahre = jahresrenditen(s, new Date().getFullYear()).reverse();
  return [el("h2", {}, "Verteilung der Tagesrenditen"), anzeige, balken.flaeche,
    ...h.aussen ? [hinweis(`${zahl(h.aussen, 0)} Tage liegen außerhalb des gezeigten Bereichs `
      + `(kleinster Wert ${zahl(h.kleinste, 1)} %, größter ${zahl(h.groesste, 1)} %).`, true)] : [],
    el("h2", {}, "Verlustrisiko für einen Tag"),
    ...risiko.map(([n, v, c]) => el("p", {}, el("b", {}, `${Math.round(n * 100)} %: `),
      `VaR ${prozent(v, 2)}, CVaR ${prozent(c, 2)}. `,
      el("span", { className: "hinweis" }, `An ${Math.round(100 - n * 100)} von 100 Tagen war der `
        + `Verlust mindestens ${prozent(v, 2)}, dann im Schnitt ${prozent(c, 2)}.`))),
    ...tabelle("Rendite je Kalenderjahr", jahre.map(j => [`${j.jahr}${j.vollstaendig ? "" : " *"}`,
      Number.isFinite(j.rendite) ? prozent(j.rendite, 1, true) : "–"])),
    hinweis("* unvollständiges Jahr", true)];
}

// --- Rollierend -----------------------------------------------------------------------

function rollierendseite(r, k) {
  if (r.art === "zins") throw new Error("Für Zinsreihen nicht sinnvoll.");
  const s = { tage: k.tage, werte: k.bereinigt };
  if (s.werte.length < 30 || s.werte.some(w => w <= 0))
    throw new Error("Mindestens 30 positive Werte nötig");
  const zeit = [s.tage[0], s.tage[s.tage.length - 1]], oben = el("div");
  const zeichne = () => {
    const alle = rollierend(s, Number(wahl.fenster)), inProzent = wahl.groesse !== "sharpe";
    const gut = alle[wahl.groesse].map(Number.isFinite), nur = x => x.filter((_, i) => gut[i]);
    const werte = nur(alle[wahl.groesse]).map(w => inProzent ? w * 100 : w);
    let titel = GROESSEN[wahl.groesse];
    if (wahl.groesse === "rendite") titel += wahl.fenster === "1096" ? " p.a." : " über das Zeitfenster";
    oben.replaceChildren(...werte.length
      ? zeitkurve(titel, { tage: nur(alle.tage), werte },
        w => inProzent ? `${zahl(w, 1)} %` : zahl(w), { zeit })
      : [el("h2", {}, titel), hinweis("Die Historie ist kürzer als das Zeitfenster.")]);
  };
  zeichne();
  return [el("div", { className: "filter" },
    beschriftet("Größe", Object.entries(GROESSEN), wahl.groesse, w => { wahl.groesse = w; zeichne(); }),
    beschriftet("Zeitfenster", FENSTER, wahl.fenster, w => { wahl.fenster = w; zeichne(); })), oben,
  ...zeitkurve("Drawdown", { tage: s.tage, werte: drawdown(s.werte).map(w => w * 100) },
    w => `${zahl(w, 1)} %`, { flaeche: true }),
  hinweis("Abstand zum bisherigen Höchststand", true)];
}
