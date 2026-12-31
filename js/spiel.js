// Bereich Spiel: Runde waehlen, handeln, in der Zeit weitergehen. Gegenstueck zu kurse/spielfenster.py.
// #spiel zeigt die Runde, #spiel/2 das dritte Papier mit Chart und Auftrag, #spiel/alle die Bilanz.
import { auswahl, beschriftet, el, haken, hinweis, kopf, legende, rechneSpaeter, zeitkurve, zustand } from "./bausteine.js";
import { abstandsmarken, Balken, Chart } from "./chart.js";
import { spielbereiche } from "./depot.js";
import { oeffneHilfe } from "./hilfe.js";
import { abTag, histogramm, minusMonate, quantil } from "./rechnen.js";
import { bilanz, gegenDieRegel, groessterVerlust, MINDESTRUNDEN, werteAus } from "./spielauswertung.js";
import { DAUERN, GEBUEHREN, neueRunde, Partie, STARTGELD } from "./spielregeln.js";
import { merke, sichere, spiele, uebernimm } from "./spielstand.js";
import { erteilen, neueUebung, pruefe, uebung, UEBUNGEN, urteil, weiter } from "./spieluebungen.js";
import { datum, euro, prozent, zahl } from "./zahlen.js";

const SCHRITTE = [["1 Tag weiter", 1], ["1 Woche weiter", 5], ["1 Monat weiter", 21]];     // Handelstage
const ZEITRAEUME = [["1 M", 1], ["6 M", 6], ["1 J", 12], ["5 J", 60], ["10 J", 120], ["Max", null]];

let offen = null;                        // angelegt_am der gezeigten Runde
let zeitraum = "1 J", neu = false;       // neu: Formular fuer eine neue Runde offen
let meldung = "";

const jahre = n => `${n} Jahr${n === 1 ? "" : "e"}`;
const knopf = (text, beiKlick, wichtig = false) => {
  const k = el("button", { type: "button", className: wichtig ? "knopf wichtig" : "knopf" }, text);
  k.onclick = beiKlick;
  return k;
};

/** "1.234,56" oder "1234,56"; NaN, wenn es keine Zahl ist */
export function betragAus(text) {
  const t = text.replace(/[\s€]/g, "");
  if (/^\d{1,3}(\.\d{3})+(,\d*)?$/.test(t)) return Number(t.replaceAll(".", "").replace(",", "."));
  return /^\d+([.,]\d*)?$/.test(t) ? Number(t.replace(",", ".")) : NaN;
}

function spielpapiere() {
  if (!zustand.puffer.has("spiel")) zustand.puffer.set("spiel", zustand.db.spielpapiere());
  return zustand.puffer.get("spiel");
}

const fertig = r => r.aufgegeben || r.heute >= r.ende;

/** Auswertung einer beendeten Runde, einmal gerechnet; null, wenn es nichts auszuwerten gibt */
function auswertung(runde, partie = null) {
  const name = `spiel ${runde.angelegt_am} ${runde.heute}`;       // puffer gilt je geladener Datenbank
  if (!zustand.puffer.has(name)) {
    let a = null;
    try {
      a = werteAus(partie ?? new Partie(runde, spielpapiere()));
    } catch (e) { /* Kurse fehlen: Die Runde selbst zeigt die Meldung */ }
    zustand.puffer.set(name, a);
  }
  return zustand.puffer.get(name);
}

export function spielseite(ort, _, nr) {
  if (nr === "alle") return alleRunden(ort);
  const runde = spiele.runden.find(r => r.angelegt_am === offen) ?? spiele.runden.at(-1);
  offen = runde?.angelegt_am ?? null;
  let p = null, fehler = "";
  if (runde) {
    try {
      p = new Partie(runde, spielpapiere());
    } catch (e) {
      fehler = e.message;
    }
  }
  const einzeln = p && nr !== undefined && Number(nr) in p.namen;
  if (einzeln) papierseite(ort, p, Number(nr)); else rundenseite(ort, p, fehler);
}

/** Aendert den Spielstand, speichert und zeichnet neu, ausser es ist inzwischen etwas anderes offen. */
async function handle(ort, arbeit) {
  meldung = "";
  try {
    arbeit();
    await merke();
  } catch (e) {
    meldung = e.message;
  }
  const [bereich, nr] = location.hash.slice(1).split("/");
  if (bereich !== "spiel") return;
  const runde = spiele.runden.find(r => r.angelegt_am === offen);
  if (nr !== undefined && runde && fertig(runde)) location.hash = "spiel";      // zu Ende: zur Auswertung
  else spielseite(ort, null, nr);
}

const fehlerfeld = text => el("p", { className: "fehler", role: "alert" }, text);
const tagtext = p => tag => p.verdeckt ? `Tag ${p.tagnummer(tag)}` : datum(tag);
const achse = (p, tage) => p.verdeckt ? abstandsmarken(tage[0], tage.at(-1), p.starttag) : null;

function lage(p, s) {
  const tag = tagtext(p), zusatz = p.verdeckt ? "" : ` · ${datum(s.tage.at(-1))}`;
  const wann = p.beendet
    ? `Runde ${p.runde.aufgegeben ? "aufgegeben" : "beendet"}, gespielt vom ${tag(s.tage[0])} bis ${tag(s.tage.at(-1))}`
    : `Tag ${p.tag} von ${p.tage}${zusatz}`;
  return el("div", { className: "lage" }, el("span", {}, wann),
    el("b", {}, `${euro(s.vermoegen)} (${prozent(s.vermoegen / p.runde.startgeld - 1, 1, true)})`),
    el("small", {}, `Bargeld ${euro(s.bargeld)} · Gebühren bisher ${euro(s.gebuehren)}`));
}

function schritte(ort, p) {
  return el("div", { className: "schritte" }, ...SCHRITTE.map(([text, tage]) =>
    knopf(text, () => handle(ort, () => weiter(p, tage)))));
}

/** Aufgabe und Ziel einer Uebung aus der geladenen Datenbank */
function aufgabentexte(u) {
  if (!zustand.puffer.has("uebungstexte")) zustand.puffer.set("uebungstexte", zustand.db.uebungstexte());
  const t = zustand.puffer.get("uebungstexte").get(u.id);
  return t ? [hinweis(t.aufgabe), hinweis(`Geschafft, wenn: ${t.ziel}`)]
    : [hinweis("Diese Datenbank enthält die Aufgabe noch nicht. Bitte in der Kurs-App am Mac mit "
      + "„Für iPhone speichern …“ neu speichern und hier laden.")];
}

/** Wie es um die Uebung steht, darunter zum Aufklappen die Aufgabe. Am Ende steht es in der Auswertung. */
function uebungsteil(p, s) {
  const u = uebung(p);
  if (!u || p.beendet) return [];
  const stand = pruefe(p, s);
  return [el("p", { className: "uebung", role: "status" }, el("b", {}, `Übung ${u.name}, ${urteil(p, stand)}: `), stand.text),
    el("details", {}, el("summary", {}, "Aufgabe"), ...aufgabentexte(u))];
}

// --- Runde -----------------------------------------------------------------------------

function rundenseite(ort, p, fehler) {
  kopf("Börsenspiel");
  const spielbar = spielpapiere().size > 0, teile = spielbereiche("spiel");
  if (meldung) teile.push(fehlerfeld(meldung));
  meldung = "";
  if (!spielbar) teile.push(hinweis("Für das Spiel fehlen noch die Kurse.\n\nÖffne am Mac das Börsenspiel "
    + "und klicke auf „Spielpaket laden“. Danach auf „Für iPhone speichern …“ klicken und die Datei hier "
    + "unter „Papiere“ neu laden."));
  if (neu && spielbar) {
    ort.replaceChildren(...teile, ...neuformular(ort));
    return;
  }
  if (spiele.runden.length > 1) teile.push(rundenwahl(ort));
  if (fehler && spielbar) teile.push(fehlerfeld(fehler));
  if (p) teile.push(...spielfeld(ort, p));
  else if (spielbar && !fehler) teile.push(hinweis("Handle mit Spielgeld an echten Kursen von früher. "
    + "Das Fragezeichen oben erklärt, wie es geht."));
  if (spielbar) teile.push(knopf("Neue Runde", () => { neu = true; spielseite(ort); window.scrollTo(0, 0); },
    !p || p.beendet));
  if (spielbar && spiele.runden.some(fertig)) teile.push(knopf("Alle Runden", () => { location.hash = "spiel/alle"; }));
  if (p && !p.beendet) teile.push(aufgeben(ort, p));
  ort.replaceChildren(...teile, ...sicherungsteil(ort));
}

function rundenwahl(ort) {
  const eintraege = spiele.runden.map((r, i) => {
    const lage = r.aufgegeben ? "aufgegeben" : fertig(r) ? "beendet" : "läuft";
    return [r.angelegt_am, `Runde ${i + 1} · ` + (r.uebung        // lange Namen werden hinten abgeschnitten
      ? `${lage} · ${UEBUNGEN.get(r.uebung).name}` : `${jahre(r.jahre)} · ${lage}`)];
  }).reverse();
  return el("div", { className: "feld" }, auswahl("Runde", eintraege, offen, w => { offen = w; spielseite(ort); }));
}

function neuformular(ort) {
  let dauer = "1", gebuehr = "niedrig", verdeckt = true, id = "";
  const gebuehren = Object.entries(GEBUEHREN).map(([name, [fest, anteil]]) =>
    [name, fest ? `${name}: ${zahl(fest, 0)} € + ${prozent(anteil)}` : name]);
  const zu = () => { neu = false; }, vorgaben = el("div");
  const zeige = () => {                  // Uebungen geben Dauer und Gebuehr vor, damit ihr Ziel dazu passt
    const u = UEBUNGEN.get(id);
    vorgaben.replaceChildren(...u ? [...aufgabentexte(u),
      hinweis(`Vorgegeben: ${jahre(u.jahre)}, Gebühr ${gebuehren.find(g => g[0] === u.gebuehr)[1]}.`, true)]
      : [hinweis(`Du bekommst ${zahl(STARTGELD, 0)} € Spielgeld, 5 Aktien und einen ETF zur Auswahl.`),
        beschriftet("Dauer", DAUERN.map(n => [n, jahre(n)]), dauer, w => { dauer = w; }),
        beschriftet("Gebühr je Auftrag", gebuehren, gebuehr, w => { gebuehr = w; })]);
  };
  zeige();
  return [el("h2", {}, "Neue Runde"),
    beschriftet("Übung", [["", "Freies Spiel"], ...[...UEBUNGEN.values()].map(u => [u.id, u.name])], id,
      w => { id = w; zeige(); }), vorgaben,
    el("div", { className: "schalter" },
      haken("Namen und Jahreszahlen verdecken", verdeckt, an => { verdeckt = an; })),
    knopf("Runde starten", () => { zu(); handle(ort, () => {
      const r = id ? neueUebung(spielpapiere(), id, verdeckt)
        : neueRunde(spielpapiere(), Number(dauer), verdeckt, GEBUEHREN[gebuehr]);
      spiele.runden.push(r);
      offen = r.angelegt_am;
    }); }, true),
    knopf("Abbrechen", () => { zu(); spielseite(ort); })];
}

function spielfeld(ort, p) {
  const s = p.stand(), tag = tagtext(p), wartend = p.offen;
  const liste = el("ul", { className: "liste" }, ...p.namen.map((name, nr) => {
    const w = p.kurse(nr).werte, wert = s.werte[nr], a = wartend.get(nr);
    const k = el("button", { type: "button" }, el("span", { className: "name" }, name),
      el("span", { className: "rechts" }, zahl(w.at(-1))),
      el("small", {}, (wert ? `${euro(wert)} (${euro(wert - s.einsatz[nr], true)})` : "nicht im Bestand")
        + (a ? ` · ${a.kauf ? "Kauf" : "Verkauf"} offen` : "")),
      el("small", { className: "rechts" }, prozent(w.at(-1) / w.at(-2) - 1, 2, true)));
    k.onclick = () => { location.hash = `spiel/${nr}`; };
    return el("li", {}, k);
  }));
  const teile = [lage(p, s), ...uebungsteil(p, s)], a = p.beendet ? auswertung(p.runde, p) : null;
  if (a) teile.push(...auswertungsteil(p, a), el("h2", {}, "Papiere"));
  else if (p.beendet) teile.push(hinweis("Die Runde wurde am ersten Tag aufgegeben, es gibt nichts auszuwerten."));
  else teile.push(schritte(ort, p));
  teile.push(liste);
  if (s.tage.length > 1 && !a) teile.push(...zeitkurve("Vermögen", { tage: s.tage, werte: s.verlauf }, w => euro(w),
    { achse: achse(p, s.tage) }, "Vermögen seit Beginn der Runde", tag));
  const zeilen = [...s.ausfuehrungen.map((e, i) => [e.auftrag, euro(e.betrag), `${tag(e.tag)} · Gebühr `
      + euro(e.gebuehr) + (a ? ` · Wirkung ${euro(a.wirkungen[i], true)}` : "")]),
    ...[...wartend.values()].map(o => [o, o.betrag === null ? "alles" : euro(o.betrag), "offen"])].reverse();
  if (zeilen.length) teile.push(el("h2", {}, "Aufträge"), el("ul", { className: "befunde" },
    ...zeilen.map(([o, betrag, zusatz]) => el("li", {},
      el("b", {}, `${o.kauf ? "Kauf" : "Verkauf"} ${p.namen[o.nr]}, ${betrag}`),
      el("span", {}, o.grund), el("small", {}, zusatz)))));
  return teile;
}

// --- Auswertung, Texte wie in kurse/spielbilanz.py -----------------------------------------

/** 0.05 -> "+5,0 Pp." (Prozentpunkte) */
const punkte = anteil => prozent(anteil, 1, true).replace("%", "Pp.");

const URTEILE = new Map([
  [null, `Für ein Urteil über Können oder Glück braucht es mindestens ${MINDESTRUNDEN} Runden mit Aufträgen.`],
  [0, "Das lässt sich nicht von Glück unterscheiden."],
  [1, "Das ist besser, als Raten erwarten lässt. Ein Beweis ist es nicht: In etwa einem von 20 Fällen kommt so "
    + "ein Ergebnis auch durch Raten zustande."],
  [-1, "Das ist schlechter, als Raten erwarten lässt. Sieh dir die Gründe hinter deinen Aufträgen an."]]);

function entscheidung(p, a, i) {
  if (i === undefined) return "–";
  const { auftrag, tag } = a.stand.ausfuehrungen[i];
  return `${auftrag.kauf ? "Kauf" : "Verkauf"} ${p.namen[auftrag.nr]} am ${datum(tag)}: `
    + `${euro(a.wirkungen[i], true)}. Dein Grund: „${auftrag.grund}“`;
}

function auswertungsteil(p, a) {
  const n = a.stand.ausfuehrungen.length, abstand = a.stand.vermoegen - a.halten.vermoegen;
  const eigen = groessterVerlust(a.stand), halten = groessterVerlust(a.halten);
  const reihe = a.wirkungen.map((_, i) => i).sort((x, y) => a.wirkungen[x] - a.wirkungen[y]);
  const gewinne = a.zufall?.map(z => z / a.runde.startgeld - 1), sortiert = gewinne && [...gewinne].sort((x, y) => x - y);
  const zeilen = [
    ["Dein Ergebnis", `${euro(a.stand.vermoegen)} (${prozent(a.rendite, 1, true)}) mit ${n} `
      + `${n === 1 ? "Auftrag" : "Aufträgen"}, nach ${euro(a.stand.gebuehren)} Gebühren`],
    ["Kaufen und Halten", `${euro(a.halten.vermoegen)} (${prozent(a.renditeHalten, 1, true)}), `
      + `du liegst ${euro(Math.abs(abstand))} ${abstand > 0 ? "darüber" : "darunter"}`],
    ["Zufallsspieler", !gewinne ? "Kein Vergleich: Du hast keinen Auftrag ausgeführt."
      : `besser als ${prozent(a.rang, 0)} von ${zahl(gewinne.length, 0)}. Die mittlere Hälfte liegt zwischen `
        + `${prozent(quantil(sortiert, 0.25), 1, true)} und ${prozent(quantil(sortiert, 0.75), 1, true)}`],
    ["Größter Rückgang", (eigen.tief < 0 ? `${prozent(eigen.tief)}, Tiefpunkt am ${datum(eigen.tag)}` : "keiner")
      + ` (Kaufen und Halten: ${prozent(halten.tief)})`],
    ["Beste Entscheidung", entscheidung(p, a, reihe.at(-1))],
    ["Schlechteste Entscheidung", entscheidung(p, a, reihe.length > 1 ? reihe[0] : undefined)]];
  const kurven = [{ name: "Du", farbe: "--f1", werte: a.stand.verlauf },
    { name: "Kaufen und Halten", farbe: "--f2", werte: a.halten.verlauf },
    ...a.regel ? [{ name: "Regel", farbe: "--f3", werte: a.regel }] : []];
  const l = legende(a.stand.tage, kurven, w => euro(w)), chart = new Chart("Vermögen im Vergleich", i => l.zeige(i));
  chart.setze(a.stand.tage, kurven);
  const punkt = (name, ...inhalt) => el("li", {}, el("b", {}, name), ...inhalt), u = a.uebung;
  const lektion = u && el("button", { type: "button", className: "imtext" }, u.lektionstitel);
  if (u) lektion.onclick = () => oeffneHilfe(u.lektion);
  const teile = [el("h2", {}, "Auswertung"), el("ul", { className: "befunde" },
    ...u ? [punkt("Übung", el("span", {}, `${u.name}: ${u.urteil}. ${u.pruefung.text}`),
      el("span", {}, "Zum Nachlesen: ", lektion))] : [],
    ...zeilen.map(([name, text]) => punkt(name, el("span", {}, text)))),
  hinweis("Steuern sind nicht abgezogen. Eine einzelne Runde sagt wenig, mehr zeigt „Alle Runden“.", true),
  el("h2", {}, "Vermögen im Vergleich"), l.element, chart.flaeche];
  if (gewinne) {
    const h = histogramm(gewinne, [a.rendite]), anzeige = el("p", { className: "ablesen einzeilig" });
    const balken = new Balken("Ergebnisse der Zufallsspieler", h, [["Du", a.rendite * 100]], i => {
      anzeige.textContent = i === null ? "Gewinn oder Verlust in der Runde in %"
        : `${zahl(h.kanten[i])} % bis ${zahl(h.kanten[i + 1])} %: ${zahl(h.anzahl[i], 0)} Zufallsspieler`;
    });
    teile.push(el("h2", {}, "Ergebnisse der Zufallsspieler"), anzeige, balken.flaeche);
    if (h.aussen) teile.push(hinweis(`Außerhalb des gezeigten Bereichs: ${h.aussen} Zufallsspieler (kleinster Wert `
      + `${zahl(h.kleinste, 1)} %, größter ${zahl(h.groesste, 1)} %).`, true));
  }
  return teile;
}

function alleRunden(ort) {
  kopf("Alle Runden", ["Runde", "spiel"]);
  rechneSpaeter(ort, () => {
    const alle = spiele.runden.map((r, i) => [i + 1, fertig(r) ? auswertung(r) : null]).filter(z => z[1]).reverse();
    if (!alle.length) return [hinweis("Noch keine Runde beendet.")];
    const b = bilanz(alle.map(z => z[1]));
    const texte = [`${b.runden} Runde${b.runden === 1 ? "" : "n"} beendet, davon ${b.besser} besser als Kaufen und `
      + `Halten. Durchschnittlicher Vorsprung: ${punkte(b.vorsprung)}`];
    if (b.rang !== null) texte.push(`Im Durchschnitt besser als ${prozent(b.rang, 0)} der Zufallsspieler. Mit reinem `
      + "Raten wären 50 % zu erwarten.");
    texte.push(URTEILE.get(b.urteil));
    const { runden, vorn } = gegenDieRegel(alle.map(z => z[1]));
    if (runden) texte.push(`Regel gegen Bauchgefühl: Die Regel lag in ${vorn} von ${runden} `
      + `Runde${runden === 1 ? "" : "n"} vorn.${runden < 3 ? " Vergleiche erst ab drei Runden." : ""}`);
    return [...texte.map(t => el("p", {}, t)), hinweis("Pp. sind Prozentpunkte Vorsprung vor Kaufen und Halten. Hier "
      + "zählen nur Runden von diesem iPhone. Am Mac siehst du sie zusammen mit den dort gespielten.", true),
    el("ul", { className: "liste" }, ...alle.map(([nr, a]) => {
      const n = a.stand.ausfuehrungen.length, { tage } = a.stand;
      const k = el("button", { type: "button" },
        el("span", { className: "name" }, `Runde ${nr}${a.runde.aufgegeben ? " (aufgegeben)" : ""}`),
        el("span", { className: "rechts" }, prozent(a.rendite, 1, true)),
        el("small", {}, `${datum(tage[0])} bis ${datum(tage.at(-1))}`),
        el("small", { className: "rechts" }, punkte(a.rendite - a.renditeHalten)),
        el("small", { className: "ganz" }, `${n} ${n === 1 ? "Auftrag" : "Aufträge"}`
          + (a.rang === null ? "" : `, besser als ${prozent(a.rang, 0)} der Zufallsspieler`)),
        ...a.uebung ? [el("small", { className: "ganz" }, `${a.uebung.name}: ${a.uebung.urteil}`)] : []);
      k.onclick = () => { offen = a.runde.angelegt_am; location.hash = "spiel"; };
      return el("li", {}, k);
    }))];
  });
}

function aufgeben(ort, p) {
  const feld = el("div");
  const frage = () => feld.replaceChildren(hinweis("Die Runde endet mit dem heutigen Stand und wird aufgedeckt. "
    + "Weiterspielen geht danach nicht mehr."),
  knopf("Ja, aufgeben", () => { window.scrollTo(0, 0); handle(ort, () => p.aufgeben()); }),
  knopf("Abbrechen", zu));
  const zu = () => feld.replaceChildren(knopf("Runde aufgeben", frage));
  zu();
  return feld;
}

function sicherungsteil(ort) {
  const datei = el("input", { type: "file", hidden: true }), antwort = hinweis("", true);
  antwort.setAttribute("role", "status");
  const versuche = async arbeit => {
    try {
      antwort.textContent = await arbeit();
    } catch (e) {
      antwort.textContent = e.message;
    }
  };
  datei.onchange = () => { if (datei.files[0]) versuche(async () => {
    const n = await uebernimm(await datei.files[0].text());
    if (!n) return "Alle Runden aus der Datei sind schon da.";
    meldung = "";
    spielseite(ort);
    return "";
  }); };
  const teile = [el("h2", {}, "Sicherung"), hinweis("Die Runden liegen nur auf diesem iPhone. Sichere sie als "
    + "Datei in iCloud Drive, im selben Ordner wie die Datenbank. Beendete Runden übernimmt der Mac von dort.", true)];
  if (spiele.runden.length) {
    const offenbar = el("p", { className: "ungesichert klein", hidden: !spiele.geaendert },
      "Seit der letzten Sicherung geändert");
    teile.push(offenbar, knopf("Spielstände sichern", () => versuche(async () => {
      const gesichert = await sichere();
      offenbar.hidden = !spiele.geaendert;
      return gesichert ? "Gesichert." : "Nicht gesichert.";
    })));
  }
  return [...teile, knopf("Sicherung einlesen", () => datei.click()), datei, antwort];
}

// --- Papier und Auftrag --------------------------------------------------------------------

function papierseite(ort, p, nr) {
  const s = p.stand(), name = p.namen[nr], k = p.kurse(nr);
  kopf(name, ["Runde", "spiel"]);
  const monate = ZEITRAEUME.find(z => z[0] === zeitraum)[1];
  const sicht = monate === null ? k : abTag(k, minusMonate(k.tage.at(-1), monate));
  const eigene = new Set(s.ausfuehrungen.filter(e => e.auftrag.nr === nr).map(e => e.tag));
  const chart = zeitkurve("", sicht, w => zahl(w), { achse: achse(p, sicht.tage),
    punkte: sicht.tage.flatMap((t, i) => eigene.has(t) ? [i] : []) },
  `Kursverlauf ${name}, Start der Runde = 100`, tagtext(p));
  const knoepfe = el("div", { className: "zeitraeume" }, ...ZEITRAEUME.map(([text]) => {
    const b = el("button", { type: "button", "aria-pressed": text === zeitraum }, text);
    b.onclick = () => { zeitraum = text; spielseite(ort, null, nr); };
    return b;
  }));
  const fehler = meldung ? [fehlerfeld(meldung)] : [];
  meldung = "";
  ort.replaceChildren(lage(p, s), ...uebungsteil(p, s), ...chart, knoepfe,
    hinweis("Start der Runde = 100. Punkte zeigen deine Käufe und Verkäufe.", true), ...fehler,
    ...p.beendet ? [] : [auftragsformular(ort, p, s, nr), el("h2", {}, "Zeit"), schritte(ort, p)]);
}

function auftragsformular(ort, p, s, nr) {
  let kauf = true;
  const a = p.offen.get(nr), art = "auftragsart";
  const betrag = el("input", { type: "text", inputMode: "decimal", autocomplete: "off", placeholder: "0,00" });
  const grund = el("input", { type: "text", maxLength: 200, autocomplete: "off",
    placeholder: "Warum? Z. B. steigt seit Wochen" });
  const prozente = el("input", { type: "text", inputMode: "decimal", autocomplete: "off", value: "10" });
  const grenze = p.runde.uebung === "grenze"
    ? el("label", { className: "feld" }, el("span", {}, "Verlustgrenze in %"), prozente) : "";
  const frei = el("span", { className: "klein" }), fehler = el("div");
  const hoechstens = () => kauf ? Math.floor(p.verfuegbar(s, nr) * 100 + 1e-6) / 100 : s.werte[nr];
  const zeigeFrei = () => { frei.textContent = `${kauf ? "Frei verfügbar" : "Im Bestand"}: ${euro(hoechstens())}`; };
  const wahl = (text, wert) => {
    const feld = el("input", { type: "radio", name: art, checked: wert === kauf });
    feld.onchange = () => {
      kauf = wert;
      betrag.value = "";
      if (grenze) grenze.hidden = !kauf;
      zeigeFrei();
    };
    return el("label", {}, feld, el("span", {}, text));
  };
  const alles = el("button", { type: "button", className: "imtext" }, "Alles");
  alles.onclick = () => { betrag.value = zahl(hoechstens()); };
  zeigeFrei();
  const absenden = () => {
    try {                                // bei einem Fehler bleiben die Eingaben stehen
      erteilen(p, nr, kauf, betragAus(betrag.value), grund.value, betragAus(prozente.value));
    } catch (e) {
      fehler.replaceChildren(fehlerfeld(e.message));
      return;
    }
    handle(ort, () => {});
  };
  return el("div", {}, el("h2", {}, "Auftrag"),
    hinweis(a ? `Offen: ${a.kauf ? "Kauf" : "Verkauf"}, ${a.betrag === null ? "alles" : euro(a.betrag)}. `
      + "Ein neuer Auftrag ersetzt ihn." : "Ausgeführt wird zum Schlusskurs des nächsten Handelstags.", true),
    ...a ? [knopf("Zurücknehmen", () => handle(ort, () => p.zuruecknehmen(nr)))] : [],
    el("div", { className: "schalter" }, wahl("Kaufen", true), wahl("Verkaufen", false)),
    el("label", { className: "feld" }, el("span", {}, "Betrag in Euro"), betrag),
    el("div", { className: "frei" }, frei, alles), grenze,
    el("label", { className: "feld" }, el("span", {}, "Grund"), grund), fehler,
    knopf("Auftrag erteilen", absenden, true));
}
