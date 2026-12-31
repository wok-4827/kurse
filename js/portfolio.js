// Modellportfolios ansehen und voruebergehend mischen, Gegenstueck zu kurse/portfolioansicht.py.
// Eine eigene Mischung steht nur im Arbeitsspeicher und verschwindet beim Schliessen der Seite.
import {
  beschriftet, breiteTabelle, el, haken, hinweis, kopf, kurseEur, legende, monateAus, SPANNEN,
  vergleicheNamen, zeitkurve, zustand } from "./bausteine.js";
import { Chart } from "./chart.js";
import {
  abschnitte, auf100, drawdown, entwicklung, kennzahlen, risikobeitraege, TOLERANZ, varCvar,
} from "./rechnen.js";
import { datum, prozent, zahl } from "./zahlen.js";

const UMSCHICHTUNG = { monatlich: "monatlich", jaehrlich: "jährlich", nie: "nie" };
const EIGENE = "eigene";

const wahl = { portfolio: "", spanne: "", anderes: "", log: false };
const mischung = { name: "Eigene Mischung", umschichtung: "jaehrlich", gewichte: new Map() };

export function portfolioseite(inhalt) {
  kopf("Portfolio");
  const papiere = new Map([...zustand.papiere.values()].map(r => r[0])
    .filter(r => !["zins", "devise"].includes(r.art)).sort(vergleicheNamen)
    .map(r => [r.papier_id, r]));        // Zinsen und Wechselkurse sind keine Anlagen
  for (const p of mischung.gewichte.keys()) if (!papiere.has(p)) mischung.gewichte.delete(p);
  if (!papiere.has(Number(wahl.anderes))) wahl.anderes = "";
  const gespeichert = zustand.db.portfolios();
  const eigene = () => wahl.portfolio === EIGENE;
  if (!eigene() && !gespeichert.some(p => String(p.id) === wahl.portfolio))
    wahl.portfolio = String(gespeichert[0]?.id ?? EIGENE);
  const aktuelles = () => eigene() ? mischung : gespeichert.find(p => String(p.id) === wahl.portfolio);
  const ort = el("div"), bearbeiten = el("div");
  const rechne = () => ort.replaceChildren(...ergebnis(aktuelles(), papiere));
  const neu = () => portfolioseite(inhalt);
  const setze = (name, danach = rechne) => w => { wahl[name] = w; danach(); };
  if (eigene()) bearbeiten.append(...mischpult(papiere, rechne));
  else {
    const knopf = el("button", { type: "button", className: "knopf" }, "Mit anderen Gewichten ausprobieren");
    knopf.onclick = () => {
      const p = aktuelles();
      mischung.gewichte = new Map([...p.gewichte].filter(([id]) => papiere.has(id)));
      mischung.umschichtung = p.umschichtung;
      wahl.portfolio = EIGENE;
      neu();
    };
    bearbeiten.append(knopf);
  }
  inhalt.replaceChildren(
    beschriftet("Portfolio", [...gespeichert.map(p => [p.id, p.name]),
      [EIGENE, "Eigene Mischung (vorübergehend)"]], wahl.portfolio, setze("portfolio", neu)),
    bearbeiten,
    el("div", { className: "filter" }, beschriftet("Zeitraum", SPANNEN, wahl.spanne, setze("spanne")),
      beschriftet("Vergleichen mit", [["", "nichts"], ...[...papiere].map(([id, r]) => [id, r.name])],
        wahl.anderes, setze("anderes"))),
    ort);
  rechne();
}

/** Gewichte und Umschichtung der eigenen Mischung */
function mischpult(papiere, rechne) {
  const summe = el("p", { className: "hinweis klein", role: "status" }), felder = new Map();
  const zeige = () => {
    const rest = 1 - [...mischung.gewichte.values()].reduce((a, b) => a + b, 0);
    summe.textContent = `Summe: ${prozent(1 - rest, 2)}` + (Math.abs(rest) <= TOLERANZ / 2 ? ""
      : rest > 0 ? `, es fehlen ${prozent(rest, 2)}` : `, ${prozent(-rest, 2)} zu viel`);
    rechne();
  };
  const text = p => mischung.gewichte.has(p)
    ? (mischung.gewichte.get(p) * 100).toFixed(2).replace(/\.?0+$/, "").replace(".", ",") : "";
  const liste = el("div", { className: "wahlliste" }, ...[...papiere].map(([p, r]) => {
    const feld = el("input", { type: "text", inputMode: "decimal", value: text(p), placeholder: "0",
      autocomplete: "off", "aria-label": `Gewicht ${r.name} in Prozent` });
    feld.oninput = () => {
      const w = Number(feld.value.trim().replace(",", "."));
      feld.setAttribute("aria-invalid", !(w >= 0 && w <= 100));
      if (w > 0 && w <= 100) mischung.gewichte.set(p, w / 100); else mischung.gewichte.delete(p);
      zeige();
    };
    felder.set(p, feld);
    return el("label", { className: "gewicht" }, el("span", {}, r.name), feld, "%");
  }));
  const gleich = el("button", { type: "button", className: "knopf" }, "Gleich verteilen");
  gleich.onclick = () => {
    const ids = [...felder.keys()].filter(p => mischung.gewichte.has(p));
    if (!ids.length) return;
    const je = Math.round(10000 / ids.length) / 10000;     // der Rundungsrest geht an das letzte
    ids.forEach((p, i) => {
      mischung.gewichte.set(p, i < ids.length - 1 ? je : 1 - je * (ids.length - 1));
      felder.get(p).value = text(p);
    });
    zeige();
  };
  const offen = el("details", { open: true }, el("summary", {}, "Gewichte"), liste, summe, gleich);
  queueMicrotask(zeige);
  return [offen, beschriftet("Auf Zielgewichte umschichten", Object.entries(UMSCHICHTUNG),
    mischung.umschichtung, w => { mischung.umschichtung = w; rechne(); })];
}

function ergebnis({ name, umschichtung, gewichte }, papiere) {
  if (!gewichte.size) return [hinweis("Trage oben für ein oder mehr Papiere ein Gewicht ein, zusammen 100 %.")];
  const anderes = wahl.anderes === "" ? null : Number(wahl.anderes);
  const kurse = new Map(), fehler = [];
  for (const p of new Set([...gewichte.keys(), ...anderes === null ? [] : [anderes]])) {
    if (!papiere.has(p)) {
      fehler.push("Ein Papier ist keine Anlage (Zins oder Devise).");
      continue;
    }
    try {
      kurse.set(p, kurseEur(papiere.get(p)));
    } catch (e) {
      fehler.push(e.message);
    }
  }
  if (fehler.length) return fehler.map(f => hinweis(f));
  let teile, von, bis, wert;
  try {
    ({ teile, von, bis } = abschnitte(kurse, monateAus(wahl.spanne)));
    wert = entwicklung(teile, gewichte, umschichtung);
  } catch (e) {
    return [hinweis(e.message)];
  }
  const texte = [`${datum(von)} bis ${datum(bis)}, in EUR, umgeschichtet: `
    + `${UMSCHICHTUNG[umschichtung]}. Ohne Handelskosten und Steuern.`];
  if (wahl.spanne === "" && kurse.size > 1) {
    const [juengstes] = [...kurse].reduce((a, b) => b[1].tage[0] > a[1].tage[0] ? b : a);
    const r = papiere.get(juengstes);
    const umgerechnet = zustand.puffer.get(r.id).tage[0] < kurse.get(juengstes).tage[0];
    texte.push("Der Beginn richtet sich nach " + (umgerechnet
      ? "den EZB-Wechselkursen, die es seit 1999 gibt." : `${r.name}.`));
  }
  if ([...kurse.keys()].some(p => papiere.get(p).art === "index")) texte.push(
    "Indizes: Manche enthalten Dividenden (DAX), andere nicht (S&P 500 als ^GSPC).");
  return [...verlauf(name, wert, anderes === null ? null : [papiere.get(anderes).name, teile.get(anderes)]),
    hinweis(texte.join(" "), true),
    ...zeitkurve("Drawdown", { tage: wert.tage, werte: drawdown(wert.werte).map(w => w * 100) },
      w => `${zahl(w, 1)} %`, { flaeche: true }),
    ...tabellenteil(wert, teile, gewichte, anderes, papiere)];
}

function verlauf(name, wert, anderes) {
  const reihen = new Map([[name, wert]]);
  if (anderes) reihen.set(`Vergleich: ${anderes[0]}`, anderes[1]);
  const { tage, werte } = auf100(reihen);
  const linien = [...werte].map(([n, w], i) => ({ name: n, farbe: `--f${i + 1}`, werte: w }));
  const l = legende(tage, linien, w => zahl(w, 1));
  const chart = new Chart(`Wertentwicklung ${name}`, i => l.zeige(i));
  const zeichne = () => chart.setze(tage, linien, { log: wahl.log });
  zeichne();
  return [el("h2", {}, "Wert, Start bei 100"), l.element, chart.flaeche,
    el("div", { className: "schalter" },
      haken("Logarithmisch", wahl.log, an => { wahl.log = an; zeichne(); }))];
}

function tabellenteil(wert, teile, gewichte, anderes, papiere) {
  let risiko = new Map();
  try {
    risiko = risikobeitraege(teile, wert.anteile);
  } catch { /* zu kurz: die Spalte bleibt leer */ }
  const volas = [];
  const zeile = (name, s, ...rest) => {
    let k = ["–", "–", "–"];
    try {
      const w = kennzahlen(s);
      volas.push(w.vola);
      k = [prozent(w.rendite), prozent(w.vola), prozent(w.drawdown)];
    } catch { /* zu kurzer Zeitraum */ }
    const [ziel, heute, beitrag] = rest.map(w => w === undefined ? "" : prozent(w));
    return [name, ziel ?? "", heute ?? "", ...k, beitrag ?? ""];
  };
  const sortiert = [...gewichte].sort((a, b) => b[1] - a[1]);
  const zeilen = [zeile(el("b", {}, "Portfolio"), wert),
    ...sortiert.map(([p, g]) =>
      zeile(papiere.get(p).name, teile.get(p), g, wert.anteile.get(p), risiko.get(p)))];
  const eigeneVolas = volas.length === zeilen.length ? volas.slice() : null;
  if (anderes !== null && !gewichte.has(anderes))
    zeilen.push(zeile(`Vergleich: ${papiere.get(anderes).name}`, teile.get(anderes)));
  const texte = [];
  try {
    const [v, c] = varCvar(wert, 0.95);
    texte.push(`An 5 von 100 Tagen verlor das Portfolio mindestens ${prozent(v, 2)}, `
      + `dann im Schnitt ${prozent(c, 2)}.`);
  } catch { /* zu kurz */ }
  if (gewichte.size > 1 && eigeneVolas) {
    const schnitt = sortiert.reduce((s, [, g], i) => s + g * eigeneVolas[i + 1], 0);
    texte.push(`Einzeln schwanken die Papiere gewichtet im Schnitt um ${prozent(schnitt)} im Jahr, `
      + `zusammen um ${prozent(eigeneVolas[0])}.`);
  }
  texte.push("Risikobeitrag: Anteil an der Schwankung bei den heutigen Anteilen, aus Wochenrenditen.");
  return [el("h2", {}, "Zusammensetzung"), breiteTabelle(["Papier", "Zielgewicht", "Anteil heute",
    "Rendite p.a.", "Volatilität p.a.", "Max. Drawdown", "Risikobeitrag"], zeilen),
  hinweis(texte.join(" "), true)];
}
