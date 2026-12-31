// Boersenspiel: Regeln, Gegenstueck zu kurse/spiel.py. Ohne Anzeige und ohne Speicher.
// Aendert sich hier oder in Python etwas, muessen beide Fassungen angepasst werden:
// tests/test_webseite_spiel.py im Projekt kursapp vergleicht sie.
//
// papiere: Map(symbol -> {symbol, name, art, erster, letzter, tage, werte}), Kurse in EUR.
// Eine Runde ist ein einfaches Objekt, so wie es gespeichert und gesichert wird; Tage stehen darin
// als Text (2008-09-15), sonst wie ueberall als Zahl ab 1970.
import { alsDatum, minusMonate, stelleAb, tagAus } from "./rechnen.js";

export const STARTGELD = 10000, MINDESTKAUF = 50, AKTIEN = 5, ETFS = 1, DAUERN = [1, 3, 5];
/** Name -> [fest je Auftrag in EUR, Anteil am Betrag] */
export const GEBUEHREN = { niedrig: [1, 0.001], hoch: [5, 0.005], keine: [0, 0] };

export const alsText = tag => alsDatum(tag).toISOString().slice(0, 10);
const plusJahre = (tag, n) => minusMonate(tag, -12 * n);

// --- Ziehen -------------------------------------------------------------------------

const ganzzahl = (bis, zufall) => Math.floor(zufall() * (bis + 1));      // 0 bis einschliesslich bis

function auswahl(liste, n, zufall) {
  const rest = [...liste];
  return Array.from({ length: n }, () => rest.splice(ganzzahl(rest.length - 1, zufall), 1)[0]);
}

/** {start, symbole}: erst der Tag, dann Papiere, die es da schon mindestens ein Jahr gab */
export function ziehe(papiere, jahre, zufall = Math.random) {
  const alle = [...papiere.values()];
  if (alle.length) {
    const von = plusJahre(Math.min(...alle.map(p => p.erster)), 1);
    const tage = minusMonate(Math.max(...alle.map(p => p.letzter)), 12 * jahre) - von;
    for (let versuch = 0; versuch < (tage > 0 ? 500 : 0); versuch++) {
      const start = von + ganzzahl(tage, zufall);
      const da = art => alle.filter(p => p.art === art && plusJahre(p.erster, 1) <= start
        && plusJahre(start, jahre) <= p.letzter).map(p => p.symbol);
      const aktien = da("aktie"), etfs = da("etf");
      if (aktien.length >= AKTIEN && etfs.length >= ETFS)
        return { start, symbole: [...auswahl(aktien, AKTIEN, zufall), ...auswahl(etfs, ETFS, zufall)] };
    }
  }
  throw new Error("Für eine Runde sind zu wenige Papiere geladen.");
}

/** Nur Tage, an denen alle gehandelt wurden: {tage, werte: [je Papier]} */
function gemeinsam(papiere, symbole) {
  const reihen = symbole.map(s => papiere.get(s));
  if (reihen.includes(undefined))
    throw new Error("Zu dieser Runde fehlen Kurse. Bitte die Datenbank am Mac neu speichern und laden.");
  const tage = [], werte = reihen.map(() => []), stellen = reihen.map(() => 0);
  for (const tag of reihen[0].tage) {
    const ueberall = reihen.every((r, k) => {
      while (r.tage[stellen[k]] < tag) stellen[k]++;
      return r.tage[stellen[k]] === tag;
    });
    if (!ueberall) continue;
    tage.push(tag);
    reihen.forEach((r, k) => werte[k].push(r.werte[stellen[k]]));
  }
  return { tage, werte };
}

export function neueRunde(papiere, jahre, verdeckt, gebuehr, zufall = Math.random, jetzt = new Date()) {
  const { start: ab, symbole } = ziehe(papiere, jahre, zufall), { tage } = gemeinsam(papiere, symbole);
  const start = alsText(tage[stelleAb(tage, ab)]);
  return {
    angelegt_am: jetzt.toISOString(),      // zugleich die Kennung der Runde, auch am Mac
    start, ende: alsText(tage[stelleAb(tage, plusJahre(ab, jahre) + 1) - 1]), heute: start,
    jahre, verdeckt, startgeld: STARTGELD, gebuehr_fest: gebuehr[0], gebuehr_anteil: gebuehr[1],
    aufgegeben: false, uebung: null,
    papiere: symbole.map(s => [s, papiere.get(s).name, papiere.get(s).art]), auftraege: [],
  };
}

// --- Rechnen ------------------------------------------------------------------------

/** Spielt alle Auftraege nach. preise: je Papier die Kurse vom Starttag bis heute. Ausgefuehrt wird
    zum Schlusskurs des ersten Handelstags nach der Erteilung, Verkaeufe zuerst. */
export function rechne(tage, preise, startgeld, fest, anteil, auftraege) {
  const stueck = preise.map(() => 0), einsatz = preise.map(() => 0);
  const verlauf = [startgeld], ausfuehrungen = [], jeTag = new Map();
  const positionen = [[...stueck]], einsaetze = [[...einsatz]];       // je Tag und Papier in EUR
  let geld = startgeld, gebuehren = 0;
  for (const a of auftraege) {
    const i = stelleAb(tage, tagAus(a.tag) + 1);
    jeTag.set(i, [...jeTag.get(i) ?? [], a]);
  }
  for (let i = 1; i < tage.length; i++) {
    for (const a of (jeTag.get(i) ?? []).sort((x, y) => x.kauf - y.kauf)) {
      const preis = preise[a.nr][i];
      let betrag = a.betrag, gebuehr, teil;
      if (a.kauf) {
        gebuehr = betrag - (betrag - fest) / (1 + anteil);
        stueck[a.nr] += (betrag - gebuehr) / preis;
        einsatz[a.nr] += betrag;
        teil = betrag / geld;
        geld -= betrag;
      } else {
        const bestand = stueck[a.nr] * preis;
        if (bestand <= 0) continue;
        betrag = betrag === null ? bestand : Math.min(betrag, bestand);
        gebuehr = Math.min(fest + anteil * betrag, betrag);
        teil = betrag / bestand;
        stueck[a.nr] *= 1 - teil;
        einsatz[a.nr] *= 1 - teil;
        geld += betrag - gebuehr;
      }
      gebuehren += gebuehr;
      ausfuehrungen.push({ tag: tage[i], auftrag: a, betrag, gebuehr, teil });
    }
    verlauf.push(stueck.reduce((summe, s, k) => summe + s * preise[k][i], geld));
    positionen.push(stueck.map((s, k) => s * preise[k][i]));
    einsaetze.push([...einsatz]);
  }
  return { bargeld: geld, werte: positionen[positionen.length - 1], einsatz, gebuehren, tage, verlauf,
    ausfuehrungen, positionen, einsaetze, vermoegen: verlauf[verlauf.length - 1] };
}

// --- Partie -------------------------------------------------------------------------

/** Eine Runde samt Kursen. Aendert das Objekt runde, speichern muss der Aufrufer. Gibt nie Kurse nach
    dem heutigen Spieltag heraus. */
export class Partie {
  #tage; #werte; #beginn; #ende;

  constructor(runde, papiere) {
    this.runde = runde;
    const { tage, werte } = gemeinsam(papiere, runde.papiere.map(p => p[0]));
    this.#beginn = stelleAb(tage, tagAus(runde.start));
    this.#ende = stelleAb(tage, tagAus(runde.ende) + 1) - 1;
    if (this.#beginn >= this.#ende)
      throw new Error("Zu dieser Runde fehlen Kurse. Bitte die Datenbank am Mac neu speichern und laden.");
    this.#tage = tage;
    this.#werte = werte.map(w => w.map(x => x / w[this.#beginn] * 100));      // Starttag = 100
  }

  get #heute() { return stelleAb(this.#tage, tagAus(this.runde.heute) + 1) - 1; }

  /** Handelstage seit dem Start */
  get tag() { return this.#heute - this.#beginn; }
  get tage() { return this.#ende - this.#beginn; }
  get beendet() { return this.runde.aufgegeben || this.tag >= this.tage; }
  /** Nach dem Ende wird aufgedeckt. */
  get verdeckt() { return this.runde.verdeckt && !this.beendet; }
  get starttag() { return this.#tage[this.#beginn]; }

  get namen() {
    return this.runde.papiere.map(([, name, art], nr) => !this.verdeckt ? name
      : art === "aktie" ? `Aktie ${String.fromCharCode(65 + nr)}` : "ETF");
  }

  /** Alle Kurse eines Papiers bis heute, auch vor dem Start: {tage, werte} */
  kurse(nr) {
    const bis = this.#heute + 1;
    return { tage: this.#tage.slice(0, bis), werte: this.#werte[nr].slice(0, bis) };
  }

  /** 0 am Starttag, davor negativ */
  tagnummer(tag) { return stelleAb(this.#tage, tag) - this.#beginn; }

  /** Map(nr -> Auftrag), noch nicht ausgefuehrt */
  get offen() {
    const heute = this.#tage[this.#heute];
    return new Map(this.beendet ? [] : this.runde.auftraege.filter(a => tagAus(a.tag) >= heute)
      .map(a => [a.nr, a]));
  }

  /** Vom Starttag bis heute: {tage, preise: [je Papier]} */
  rundenkurse() {
    const von = this.#beginn, bis = this.#heute + 1;
    return { tage: this.#tage.slice(von, bis), preise: this.#werte.map(w => w.slice(von, bis)) };
  }

  /** Vorgabe: mit den eigenen Auftraegen */
  stand(auftraege = this.runde.auftraege) {
    const r = this.runde, { tage, preise } = this.rundenkurse();
    return rechne(tage, preise, r.startgeld, r.gebuehr_fest, r.gebuehr_anteil, auftraege);
  }

  /** Bargeld abzueglich offener Kaeufe anderer Papiere. Verkaufserloese zaehlen noch nicht. */
  verfuegbar(stand, nr) {
    let frei = stand.bargeld;
    for (const a of this.offen.values()) if (a.kauf && a.nr !== nr) frei -= a.betrag;
    return Math.max(0, frei);
  }

  /** Merkt einen Auftrag fuer den naechsten Handelstag vor. Ersetzt einen offenen. Mit Uebung nur ueber
      spieluebungen.js aufrufen, ebenso weiter. */
  erteilen(nr, kauf, betrag, grund, grenze = null) {
    const stand = this.stand();
    grund = grund.trim();
    if (this.beendet) throw new Error("Die Runde ist beendet.");
    if (!Number.isFinite(betrag)) throw new Error("Bitte einen Betrag angeben.");
    if (!grund) throw new Error("Bitte kurz den Grund angeben.");
    if (kauf) {
      const frei = this.verfuegbar(stand, nr);
      if (betrag < MINDESTKAUF) throw new Error("Ein Kauf muss mindestens 50 € betragen.");
      if (betrag > frei + 0.005) throw new Error("So viel Bargeld ist nicht frei.");
      betrag = Math.min(betrag, frei);
    } else {
      if (stand.werte[nr] <= 0) throw new Error("Von diesem Papier hast du nichts im Bestand.");
      if (betrag <= 0) throw new Error("Bitte einen Betrag angeben.");
      if (betrag >= stand.werte[nr] - 0.01) betrag = null;               // Rundung: Es bleibt kein Rest
    }
    this.zuruecknehmen(nr);
    this.runde.auftraege.push({ tag: alsText(this.#tage[this.#heute]), nr, kauf, betrag, grund, grenze });
    this.runde.auftraege.sort((a, b) => a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : a.nr - b.nr);
  }

  zuruecknehmen(nr) {
    const a = this.offen.get(nr);
    if (a) this.runde.auftraege.splice(this.runde.auftraege.indexOf(a), 1);
  }

  weiter(handelstage) {
    if (!this.beendet)
      this.runde.heute = alsText(this.#tage[Math.min(this.#heute + handelstage, this.#ende)]);
  }

  aufgeben() { this.runde.aufgegeben = true; }
}
