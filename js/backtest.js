// Reiter Backtest eines Papiers, Gegenstueck zu kurse/backtestansicht.py.
import { beschriftet, breiteTabelle, el, haken, hinweis, legende, zahlenfeld, zustand } from "./bausteine.js";
import { Chart } from "./chart.js";
import { QUELLENNAMEN } from "./fundamental.js";
import { bereinige, kennzahlenJeTag } from "./geschaeftszahlen.js";
import { auswerten, durchschnitt, halten, kgvGrenze, momentum, rechne, teile } from "./regeln.js";
import { datum, prozent, zahl } from "./zahlen.js";

const REGELN = { halten: "Kaufen und Halten", durchschnitt: "Gleitender Durchschnitt", momentum: "Momentum",
  kgv: "KGV-Grenze" };
const FELDER = { durchschnitt: ["Handelstage", [10, 500], 0], momentum: ["Monate", [1, 36], 0],
  kgv: ["KGV unter", [1, 200], 1] };
const wahl = { regel: "durchschnitt", durchschnitt: 200, momentum: 12, kgv: 20, kosten: 0.1, log: false };

export function backtestseite(r, k) {
  if (["zins", "devise"].includes(r.art))
    throw new Error("Zinsen und Wechselkurse sind keine Anlagen, daher kein Backtest.");
  const ort = el("div"), feldort = el("div");
  const zeige = () => {
    try {
      ort.replaceChildren(...ergebnis(r, k));
    } catch (e) {
      ort.replaceChildren(hinweis(e.message));
    }
  };
  const feld = () => {
    const [name, grenzen, stellen] = FELDER[wahl.regel] ?? [];
    feldort.hidden = !name;
    feldort.replaceChildren(...name ? [zahlenfeld(name, wahl[wahl.regel], grenzen, stellen,
      w => { wahl[wahl.regel] = w; zeige(); })] : []);
  };
  feld();
  zeige();
  return [beschriftet("Regel", Object.entries(REGELN), wahl.regel, w => { wahl.regel = w; feld(); zeige(); }),
    el("div", { className: "filter" }, feldort,
      zahlenfeld("Kosten je Handel (%)", wahl.kosten, [0, 5], 2, w => { wahl.kosten = w; zeige(); })), ort];
}

/** [Signal, Beschreibung der Regel] */
function signal(r, k, s) {
  const n = wahl[wahl.regel];
  if (wahl.regel === "halten") return [halten(s), "Einmal kaufen und behalten."];
  if (wahl.regel === "durchschnitt") return [durchschnitt(s, n),
    `Investiert, solange der Kurs über seinem Durchschnitt der letzten ${n} Handelstage liegt.`];
  if (wahl.regel === "momentum") return [momentum(s, n),
    `Investiert, solange der Kurs höher steht als vor ${n === 1 ? "einem Monat" : `${n} Monaten`}.`];
  const [quelle] = zustand.db.fundamentalquellen(r.papier_id);
  if (!quelle) throw new Error("Für diese Regel fehlen Geschäftszahlen. Bei Aktien lassen sie sich am Mac im "
    + "Reiter „Fundamental“ laden.");
  const werte = bereinige(zustand.db.fundamentalwerte(r.papier_id, quelle), zustand.db.splits(r.papier_id));
  const { reihen, hinweis: warnung } = kennzahlenJeTag(werte, k.tage, k.schluss, r.waehrung);
  if (!reihen.kgv.some(Number.isFinite))
    throw new Error(warnung ?? "Aus den Geschäftszahlen ergibt sich kein KGV.");
  return [kgvGrenze(reihen.kgv, n), `Investiert, solange das KGV unter ${zahl(n, 1)} liegt, nach dem damals `
    + `veröffentlichten Stand (${QUELLENNAMEN[quelle]}). Bei Verlust oder veralteten Zahlen nicht investiert.`];
}

function ergebnis(r, k) {
  const s = { tage: k.tage, werte: k.bereinigt }, kosten = wahl.kosten / 100;
  const [zeichen, text] = signal(r, k, s);
  const regel = rechne(s, zeichen, kosten);
  // Kaufen und Halten startet am selben Tag, sonst waere der Vergleich schief
  const vergleich = rechne(s, halten(s), kosten, regel.tage[0]);
  const { tage } = regel, abschnitte = teile(tage), trennung = tage[abschnitte[1][1]];
  const kurven = [...wahl.regel === "halten" ? []
    : [{ name: REGELN[wahl.regel], farbe: "--f1", werte: regel.werte, e: regel }],
  { name: REGELN.halten, farbe: "--f2", werte: vergleich.werte, e: vergleich }];

  const zeilen = [], vorsprung = [];
  ["Gesamt", "Erste 70 %", "Letzte 30 %"].forEach((name, i) => {
    const werte = kurven.map(x => auswerten(x.e, ...abschnitte[i]));
    werte.forEach((w, j) => zeilen.push([`${name}: ${kurven[j].name}`, prozent(w.rendite), prozent(w.vola),
      prozent(w.drawdown), zahl(w.handel, 0), prozent(w.investiert, 0)]));
    if (werte.length > 1) vorsprung.push(abstand(werte[0].rendite - werte[1].rendite));
  });
  const texte = [];
  if (vorsprung.length) texte.push("Rendite pro Jahr gegenüber Kaufen und Halten: in den ersten 70 % "
    + `${vorsprung[1]}, in den letzten 30 % ${vorsprung[2]}. Wer Einstellungen sucht, sollte nur auf den `
    + "ersten Abschnitt schauen und mit dem zweiten prüfen.");
  texte.push("Ohne Steuern, nicht angelegtes Geld bringt keine Zinsen, Kurse in Originalwährung.");
  if (r.art === "index") texte.push("Manche Indizes enthalten Dividenden (DAX), andere nicht (S&P 500 als "
    + "^GSPC); ohne sie schneidet vor allem Kaufen und Halten zu schlecht ab.");
  texte.push("Die Vergangenheit ist keine Vorhersage.");

  const l = legende(tage, kurven, w => zahl(w, 1)), chart = new Chart("Wert, Start bei 100", i => l.zeige(i));
  const zeichne = () => chart.setze(tage, kurven, { log: wahl.log, trennung });
  zeichne();
  return [hinweis(`${text} Gehandelt wird zum Schlusskurs des nächsten Handelstags. ${datum(tage[0])} bis `
    + `${datum(tage[tage.length - 1])}; die senkrechte Linie am ${datum(trennung)} trennt die ersten 70 % `
    + "von den letzten 30 %.", true),
  el("h2", {}, "Wert, Start bei 100"), l.element, chart.flaeche,
  el("div", { className: "schalter" }, haken("Logarithmisch", wahl.log, an => { wahl.log = an; zeichne(); })),
  breiteTabelle(["", "Rendite p.a.", "Volatilität p.a.", "Max. Drawdown", "Käufe und Verkäufe",
    "Zeit investiert"], zeilen), ...texte.map(t => hinweis(t, true))];
}

function abstand(d) {
  const text = zahl(Math.abs(d) * 100, 1);
  return text === "0,0" ? "gleichauf" : `${text} Prozentpunkte ${d > 0 ? "mehr" : "weniger"}`;
}
