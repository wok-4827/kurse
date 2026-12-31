// Boersenspiel: Auswertung beendeter Runden, Koennen oder Glueck? Gegenstueck zu
// kurse/spielauswertung.py, ohne Anzeige. Beide zusammen aendern.
import { drawdown, mittel, stelleAb } from "./rechnen.js";
import { alsText } from "./spielregeln.js";
import { pruefe, regelspieler, uebung, urteil } from "./spieluebungen.js";

export const SPIELER = 1000, MINDESTRUNDEN = 10;

/** Was jeder Auftrag bis zum Ende der Runde gebracht hat, in EUR nach Gebuehren. Kauf: Gewinn mit genau
    diesem Geld; Verkauf: was er gegenueber Behalten erspart (+) oder gekostet (-) hat. */
export function wirkungen(ausfuehrungen, { tage, preise }) {
  const ergebnis = [], posten = preise.map(() => []);
  ausfuehrungen.forEach((e, i) => {
    const kurse = preise[e.auftrag.nr], preis = kurse[stelleAb(tage, e.tag)];
    if (e.auftrag.kauf) {
      ergebnis.push(-e.betrag);
      posten[e.auftrag.nr].push([i, (e.betrag - e.gebuehr) / preis]);
      return;
    }
    for (const p of posten[e.auftrag.nr]) {
      ergebnis[p[0]] += p[1] * e.teil * preis * (1 - e.gebuehr / e.betrag);
      p[1] *= 1 - e.teil;
    }
    ergebnis.push(e.betrag * (1 - kurse.at(-1) / preis) - e.gebuehr);
  });
  posten.forEach((liste, nr) => { for (const [i, stueck] of liste) ergebnis[i] += stueck * preise[nr].at(-1); });
  return ergebnis;
}

/** Zufallszahlen von 0 bis unter 1 (mulberry32), in Python genauso: spielauswertung.wuerfel */
export function wuerfel(start) {
  let a = start >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ a >>> 15, a | 1);
    t = (t ^ t + Math.imul(t ^ t >>> 7, t | 61)) >>> 0;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/** Endvermoegen eines Zufallsspielers: handelt wie der Spieler, aber versatz Tage verschoben (nach dem
    letzten Tag geht es beim ersten weiter) und tausch[nr] statt Papier nr. */
function spieleNach(markt, n, runde, auftraege, versatz, tausch) {
  const stueck = tausch.map(() => 0);
  let geld = runde.startgeld;
  for (const { i, nr, kauf, teil } of auftraege) {
    const preis = markt[tausch[nr]][versatz + i];
    if (kauf) {
      const betrag = teil * geld;
      const gebuehr = Math.min(betrag - (betrag - runde.gebuehr_fest) / (1 + runde.gebuehr_anteil), betrag);
      stueck[nr] += (betrag - gebuehr) / preis;
      geld -= betrag;
    } else {
      const betrag = teil * stueck[nr] * preis;
      stueck[nr] *= 1 - teil;
      geld += betrag - Math.min(runde.gebuehr_fest + runde.gebuehr_anteil * betrag, betrag);
    }
  }
  return stueck.reduce((summe, s, nr) => summe + s * markt[tausch[nr]][versatz + n], geld);
}

/** Bei derselben Runde immer dieselben Spieler, auch am Mac. */
export function zufallsspieler({ tage, preise }, runde, ausfuehrungen, anzahl = SPIELER) {
  const n = tage.length - 1, zufall = wuerfel(Date.parse(runde.angelegt_am) % 4294967296);
  const markt = preise.map(p => {
    const m = [1];
    for (let i = 0; i < 2 * n; i++) m.push(m[i] * (p[i % n + 1] / p[i % n]));
    return m;
  });
  const auftraege = ausfuehrungen.map(e => ({ i: stelleAb(tage, e.tag), nr: e.auftrag.nr,
    kauf: e.auftrag.kauf, teil: e.teil }));
  return Array.from({ length: anzahl }, () => {
    const versatz = Math.floor(zufall() * n), tausch = preise.map((_, nr) => nr);
    for (let i = tausch.length - 1; i > 0; i--) {
      const j = Math.floor(zufall() * (i + 1));
      [tausch[i], tausch[j]] = [tausch[j], tausch[i]];
    }
    return spieleNach(markt, n, runde, auftraege, versatz, tausch);
  });
}

/** {tief, tag}: tiefster Abstand zum bisherigen Hoechststand */
export function groessterVerlust({ tage, verlauf }) {
  const d = drawdown(verlauf);
  let i = 0;
  for (let k = 1; k < d.length; k++) if (d[k] < d[i]) i = k;
  return { tief: d[i], tag: tage[i] };
}

/** null, wenn die Runde noch laeuft oder schon am ersten Tag aufgegeben wurde */
export function werteAus(partie) {
  if (!partie.beendet || partie.tag < 1) return null;
  const { runde } = partie, stand = partie.stand(), kurse = partie.rundenkurse();
  const halten = partie.stand(kurse.preise.map((_, nr) => ({ tag: alsText(kurse.tage[0]), nr, kauf: true,
    betrag: runde.startgeld / kurse.preise.length, grund: "" })));
  let zufall = null, rang = null;
  if (stand.ausfuehrungen.length) {
    zufall = zufallsspieler(kurse, runde, stand.ausfuehrungen);
    const eigen = stand.vermoegen;       // Gleichstand zaehlt halb
    const anteil = bedingung => zufall.filter(bedingung).length / zufall.length;       // Rundung wie am Mac
    rang = anteil(z => z < eigen - 0.01) + anteil(z => Math.abs(z - eigen) <= 0.01) / 2;
  }
  const w = wirkungen(stand.ausfuehrungen, kurse), pruefung = pruefe(partie, stand, w);
  return { runde, stand, halten, zufall, rang, wirkungen: w,
    uebung: pruefung && { ...uebung(partie), urteil: urteil(partie, pruefung), pruefung },
    regel: runde.uebung === "regel" ? regelspieler(partie).verlauf : null,
    rendite: stand.vermoegen / runde.startgeld - 1, renditeHalten: halten.vermoegen / runde.startgeld - 1 };
}

/** {runden, vorn}: Uebung "Regel gegen Bauchgefuehl", davon Regel vorn; nur geschaffte zaehlen */
export function gegenDieRegel(auswertungen) {
  const runden = auswertungen.filter(a => a.regel && a.uebung.pruefung.gut);
  return { runden: runden.length, vorn: runden.filter(a => a.regel.at(-1) > a.stand.vermoegen).length };
}

/** urteil: 1 besser, -1 schlechter als Raten, 0 weder noch, null = zu wenige Runden */
export function bilanz(auswertungen) {
  const vorsprung = auswertungen.map(a => a.rendite - a.renditeHalten);
  const raenge = auswertungen.filter(a => a.rang !== null).map(a => a.rang);
  const rang = raenge.length ? mittel(raenge) : null;
  let urteil = null;
  if (raenge.length >= MINDESTRUNDEN) {
    const grenze = 1.645 * Math.sqrt(1 / 12 / raenge.length);
    urteil = rang > 0.5 + grenze ? 1 : rang < 0.5 - grenze ? -1 : 0;
  }
  return { runden: vorsprung.length, besser: vorsprung.filter(v => v > 0).length,
    vorsprung: mittel(vorsprung), rang, urteil };
}
