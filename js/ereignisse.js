// Reiter Ereignisse eines Papiers und Liste aller Ereignisse, Gegenstueck zu
// kurse/ereignisansicht.py. Eintragen, Aendern und Importieren geht nur am Mac.
import { bereinigte, beschriftet, breiteTabelle, el, hinweis, kopf, zeitkurve, zustand } from "./bausteine.js";
import { tagAus } from "./rechnen.js";
import { RAND, studie, WENIGE } from "./studie.js";
import { datum, prozent, pWert, zahl } from "./zahlen.js";

const QUELLEN = { manuell: "von Hand", csv: "CSV-Datei", fed: "Fed", ezb: "EZB" };
const AUF_EINMAL = 100;
// massstab: null = noch nicht gewaehlt, "" = eigener Durchschnitt, sonst id der Reihe
const wahl = { papier: null, massstab: null, von: 0, bis: 1, art: "", filter: "" };

const klein = (a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0;

export function ereignisseite(r, k) {
  if (r.art === "zins") throw new Error("Für Zinsreihen gibt es keine Auswertung.");
  const jeArt = new Map();
  for (const e of zustand.db.ereignisse(r.papier_id)) {
    if (!jeArt.has(e.art)) jeArt.set(e.art, []);
    jeArt.get(e.art).push(e);
  }
  if (!jeArt.size) throw new Error("Noch keine Ereignisse für dieses Papier. Bitte am Mac eintragen oder "
    + "importieren und die Datenbank neu speichern.");
  const arten = [...jeArt.keys()].sort(klein);
  // Indizes sind selbst der Markt; Vorgabe ist ein Index in derselben Waehrung
  const fremd = x => Number(x.waehrung !== r.waehrung);
  const indizes = r.art !== "aktie" ? [] : [...zustand.papiere.values()].map(x => x[0])
    .filter(x => x.art === "index").sort((a, b) => fremd(a) - fremd(b) || klein(a.name, b.name));
  if (wahl.papier !== r.papier_id || (wahl.massstab && !indizes.some(x => String(x.id) === wahl.massstab)))
    wahl.massstab = indizes.length && !fremd(indizes[0]) ? String(indizes[0].id) : "";
  wahl.papier = r.papier_id;
  if (!arten.includes(wahl.art)) wahl.art = arten[0];

  const ort = el("div"), tage = Array.from({ length: 2 * RAND + 1 }, (_, i) => [i - RAND, String(i - RAND)]);
  const zeige = () => ort.replaceChildren(...auswertung(r, { tage: k.tage, werte: k.bereinigt }, jeArt, arten));
  const grenze = (name, eigene, andere) => beschriftet(name, tage, wahl[eigene], w => {
    wahl[eigene] = Number(w);            // von darf nicht hinter bis liegen; das andere zieht mit
    if (wahl.von > wahl.bis) felder[andere].querySelector("select").value = wahl[andere] = wahl[eigene];
    zeige();
  });
  const felder = { von: grenze("Fenster von Tag", "von", "bis"), bis: grenze("bis Tag", "bis", "von") };
  zeige();
  return [beschriftet("Maßstab", [["", "Eigener Durchschnitt"], ...indizes.map(x => [x.id, x.name])],
    wahl.massstab, w => { wahl.massstab = w; zeige(); }),
  el("div", { className: "filter" }, felder.von, felder.bis),
  hinweis("Handelstage, 0 ist der Tag des Ereignisses", true), ort];
}

function auswertung(r, s, jeArt, arten) {
  const markt = wahl.massstab ? bereinigte(Number(wahl.massstab)) : null;
  const studien = new Map(), fehler = new Map();
  for (const art of arten) try {
    studien.set(art, studie(s, jeArt.get(art).map(e => tagAus(e.datum)), markt, wahl.von, wahl.bis));
  } catch (e) {
    fehler.set(art, e.message);
  }
  const zeilen = arten.map(art => {
    const st = studien.get(art);
    if (!st) return [art, "0", "–", "–", "–", "–", "–", "–"];
    return [art, zahl(st.einzel.length, 0), prozent(st.mittel, 2, true),
      Number.isNaN(st.von) ? "–" : `${prozent(st.von, 2)} bis ${prozent(st.bis, 2)}`,
      Number.isNaN(st.streuung) ? "–" : prozent(st.streuung, 2), prozent(st.ueblich, 2),
      Number.isNaN(st.p) ? "–" : pWert(st.p),
      st.einzel.length < WENIGE ? "zu wenige" : st.p < 0.05 ? "ja" : "nein"];
  });
  const ort = el("div");
  const zeige = () => ort.replaceChildren(...studien.has(wahl.art)
    ? einzelne(r, studien.get(wahl.art), jeArt.get(wahl.art), studien.size)
    : [hinweis(`${wahl.art}: ${fehler.get(wahl.art)}`)]);
  zeige();
  return [breiteTabelle(["Ereignisart", "Anzahl", "Ungewöhnliche Rendite", "95 %-Bereich", "Streuung", "Üblich",
    "p-Wert", "Belegt"], zeilen),
  beschriftet("Einzeln ansehen", arten.map(a => [a, a]), wahl.art, w => { wahl.art = w; zeige(); }), ort];
}

function einzelne(r, st, ereignisse, anzahlArten) {
  const titel = new Map();
  for (const e of ereignisse) {
    const tag = tagAus(e.datum);
    titel.set(tag, [...titel.get(tag) ?? [], e.titel]);
  }
  const { tage, werte } = st.verlauf;
  // Der Chart zaehlt Handelstage um das Ereignis; Tag n reicht von n - 1 bis n
  const kurve = zeitkurve(`${wahl.art}: Durchschnitt, aufsummiert`, { tage, werte: werte.map(w => w * 100) },
    w => `${zahl(w)} %`, { achse: [-10, -5, 0, 5, 10].map(t => [t, String(t)]), band: [wahl.von - 1, wahl.bis] },
    undefined, t => t === 0 ? "am Tag des Ereignisses"
      : `${Math.abs(t)} Handelstag${Math.abs(t) === 1 ? "" : "e"} ${t < 0 ? "davor" : "danach"}`);
  return [...kurve, hinweis("Grau: ausgewertetes Fenster", true), ...deutung(r, st, anzahlArten),
    el("h2", {}, "Einzelne Ereignisse"),
    breiteTabelle(["Ereignis", "Tag", "Rendite", "Auffällig"], [...st.einzel].reverse().map(e =>
      [titel.get(e.ereignistag).join(", "), datum(e.handelstag), prozent(e.rendite, 2, true),
        e.auffaellig ? "ja" : "nein"]))];
}

function deutung(r, st, anzahlArten) {
  const n = st.einzel.length, texte = [], belegt = st.p < 0.05;
  if (n < WENIGE) texte.push(`Achtung: nur ${n} Ereignis${n > 1 ? "se" : ""}. Unter ${WENIGE} ist ein `
    + "Durchschnitt kaum belastbar.");
  else if (belegt) texte.push(`${r.name} lag im Fenster im Schnitt ${prozent(Math.abs(st.mittel), 2)} `
    + `${st.mittel > 0 ? "über" : "unter"} dem Erwarteten. Das ist statistisch belegt.`);
  else texte.push(`Eine Wirkung in eine bestimmte Richtung ist für ${r.name} nicht belegt.`);
  if (n >= WENIGE && st.streuung > 1.2 * st.ueblich) texte.push(`Die Ausschläge waren ${belegt ? "" : "aber "}`
    + `größer als üblich (${prozent(st.streuung, 2)} statt ${prozent(st.ueblich, 2)}).`);
  if (anzahlArten > 1) texte.push("Bei vielen Arten ist etwa jede zwanzigste nur zufällig belegt.");
  for (const [anzahl, text] of [[st.bevorstehend, "noch nicht abgeschlossen"],
    [st.ohneHistorie, "ohne ausreichende Kurse davor"],
    [st.ueberlappend, "mit einem Fenster, das sich mit dem vorigen überschneidet"]])
    if (anzahl) texte.push(`${anzahl} ${text}.`);
  texte.push("Ereignisse anderer Art zur selben Zeit lassen sich nicht trennen, und Erwartetes steckt oft schon "
    + "vorher im Kurs.");
  return [el("p", {}, texte.join(" "))];
}

// --- Liste aller Ereignisse --------------------------------------------------------------

export function ereignisliste(inhalt) {
  kopf("Ereignisse", ["Mehr", "mehr"]);
  const alle = zustand.db.alleEreignisse(), arten = [...new Set(alle.map(e => e.art))].sort(klein);
  if (!alle.length) return inhalt.replaceChildren(hinweis("Noch keine Ereignisse. Bitte am Mac im Reiter "
    + "Ereignisse eintragen oder laden und die Datenbank neu speichern."));
  if (!arten.includes(wahl.filter)) wahl.filter = "";
  const ort = el("div");
  const zeige = () => {
    const passend = alle.filter(e => !wahl.filter || e.art === wahl.filter), n = passend.length;
    const zeilen = el("ul", { className: "befunde" });
    const mehr = el("button", { type: "button", className: "knopf" }, "Weitere zeigen");
    let gezeigt = 0;
    mehr.onclick = () => {
      zeilen.append(...passend.slice(gezeigt, gezeigt + AUF_EINMAL).map(eintrag));
      gezeigt += AUF_EINMAL;
      mehr.hidden = gezeigt >= n;
    };
    mehr.onclick();
    ort.replaceChildren(hinweis(`${zahl(n, 0)} Ereignis${n === 1 ? "" : "se"}. Das Datum ist der Tag, an dem es `
      + "bekannt wurde.", true), zeilen, mehr);
  };
  inhalt.replaceChildren(beschriftet("Art", [["", "Alle Arten"], ...arten.map(a => [a, a])], wahl.filter,
    w => { wahl.filter = w; zeige(); }), ort);
  zeige();
}

function eintrag(e) {
  return el("li", {}, el("b", {}, `${datum(tagAus(e.datum))}, ${e.art}`), el("span", {}, e.titel),
    e.papier === null ? el("small", {}, "Ganzer Markt")
      : el("a", { href: `#papier/${e.papier_id}/ereignisse` }, e.papier),
    el("small", {}, `Quelle: ${QUELLEN[e.quelle] ?? e.quelle}`), ...e.notiz ? [el("small", {}, e.notiz)] : []);
}
