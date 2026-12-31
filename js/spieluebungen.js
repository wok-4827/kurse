// Uebungen des Boersenspiels, Gegenstueck zu kurse/spieluebungen.py, ohne Anzeige. Beide zusammen aendern.
// Bewertet wird die eingehaltene Regel, nie der Gewinn.
import { stelleAb, tagAus } from "./rechnen.js";
import { durchschnitt } from "./regeln.js";
import { alsText, GEBUEHREN, neueRunde } from "./spielregeln.js";
import { prozent, zahl } from "./zahlen.js";

const HOECHSTGEBUEHR = 100;              // EUR
const HOECHSTANTEIL = 0.30;              // eines Papiers nach einem Kauf
const MINDESTANTEIL = 0.05;              // ab dann zaehlt ein Papier beim Streuen
const MINDESTPAPIERE = 4;
const RUECKGANG = 0.25;
const DANACH = 126;                      // Handelstage, etwa ein halbes Jahr
const MINDESTENS_DANACH = 21;            // so viele muessen es vor dem Ende der Runde noch sein
export const GRENZEN = [5, 30];          // Prozent
const MINDESTVERKAEUFE = 5;
const REGELTAGE = 200, REGELABSTAND = 21;      // Durchschnitt und Abstand der Pruefungen, Handelstage

/** id -> {id, name, jahre, gebuehr (Name in GEBUEHREN), lektion (Hilfeseite), lektionstitel}.
    Aufgabe und Ziel stehen nur in der Datenbank (daten.js, uebungstexte), denn diese Datei ist oeffentlich. */
export const UEBUNGEN = new Map([
  { id: "ruhe", name: "Ruhige Hand", jahre: 1, gebuehr: "hoch",
    lektion: "einfuehrung/denkfehler", lektionstitel: "Gute Daten und typische Denkfehler" },
  { id: "streuen", name: "Streuen", jahre: 3, gebuehr: "niedrig",
    lektion: "einfuehrung/portfolio", lektionstitel: "Ein Portfolio bauen" },
  { id: "schwer", name: "Schwere Zeiten", jahre: 3, gebuehr: "niedrig",
    lektion: "einfuehrung/rendite-risiko", lektionstitel: "Rendite und Risiko" },
  { id: "grenze", name: "Verluste begrenzen", jahre: 1, gebuehr: "niedrig",
    lektion: "einfuehrung/rendite-risiko", lektionstitel: "Rendite und Risiko" },
  { id: "laufen", name: "Gewinne laufen lassen", jahre: 3, gebuehr: "niedrig",
    lektion: "einfuehrung/denkfehler", lektionstitel: "Gute Daten und typische Denkfehler" },
  { id: "regel", name: "Regel gegen Bauchgefühl", jahre: 3, gebuehr: "niedrig",
    lektion: "fortgeschritten/backtests", lektionstitel: "Backtests und Überanpassung" },
].map(u => [u.id, u]));

/** gut: true bisher eingehalten oder geschafft, false verfehlt, null offen oder ungewertet */
const pruefung = (gut, text) => ({ gut, text });
const tageText = (erfuellt, vergangen) => `an ${erfuellt} von bisher ${vergangen} Tagen`;
const summe = werte => werte.reduce((a, b) => a + b, 0);
const eindeutig = namen => [...new Set(namen)].join(", ");

/** An mindestens der Haelfte der Tage: true, false = nicht mehr erreichbar, null = offen */
function oftGenug(erfuellt, partie) {
  if (erfuellt * 2 >= partie.tage) return true;
  return (erfuellt + partie.tage - partie.tag) * 2 < partie.tage ? false : null;
}

/** false, wenn einer verfehlt ist; sonst null, wenn einer offen ist */
const zusammen = (...teile) => teile.includes(false) ? false : teile.includes(null) ? null : true;

function ruhe(partie, stand) {
  const n = stand.positionen.filter((p, i) => i && summe(p) >= 0.5 * stand.verlauf[i]).length;
  return pruefung(zusammen(stand.gebuehren <= HOECHSTGEBUEHR + 0.005, oftGenug(n, partie)),
    `${zahl(stand.gebuehren)} von höchstens ${zahl(HOECHSTGEBUEHR, 0)} € Gebühren, mindestens zur Hälfte angelegt `
    + `${tageText(n, partie.tag)}.`);
}

function streuen(partie, stand) {
  const { positionen, verlauf, tage } = stand;
  const n = positionen.filter((p, i) => i
    && p.filter(w => w >= MINDESTANTEIL * verlauf[i]).length >= MINDESTPAPIERE).length;
  // nach dem Stand am Tag der Erteilung, denn mehr konnte man nicht wissen
  const zuViel = a => {
    const i = stelleAb(tage, tagAus(a.tag) + 1) - 1;
    return a.kauf && positionen[i][a.nr] + a.betrag > HOECHSTANTEIL * verlauf[i] + 0.01;
  };
  const verstoesse = stand.ausfuehrungen.map(e => e.auftrag).filter(zuViel);
  let text = `Vier Papiere oder mehr ${tageText(n, partie.tag)}.`;
  if (verstoesse.length)
    text = `Zu viel auf einmal gekauft: ${eindeutig(verstoesse.map(a => partie.namen[a.nr]))}. ${text}`;
  const offen = [...partie.offen.values()].filter(zuViel).map(a => partie.namen[a.nr]);
  if (offen.length) text += ` Achtung: Der offene Kauf von ${offen.join(", ")} bringt das Papier über 30 %. `
    + "Noch kannst du ihn zurücknehmen.";
  return pruefung(zusammen(!verstoesse.length, oftGenug(n, partie)), text);
}

function schwer(partie, stand) {
  const { preise } = partie.rundenkurse(), { tage, positionen, verlauf } = stand;
  let hoch = 0;
  const abstand = tage.map((_, i) => {
    const schnitt = summe(preise.map(p => p[i] / p[0])) / preise.length;
    hoch = Math.max(hoch, schnitt);
    return schnitt / hoch - 1;
  });
  const beginn = abstand.findIndex(a => a <= -RUECKGANG);
  if (beginn < 0) return pruefung(null, partie.beendet ? "Einen starken Rückgang gab es in dieser Runde nicht."
    : `Die sechs Papiere liegen im Durchschnitt ${prozent(-abstand.at(-1), 0)} unter ihrem Höchststand. `
      + "Ernst wird es ab 25 %.");
  const ende = Math.min(beginn + DANACH, partie.tage), text = `Starker Rückgang am Tag ${beginn}. `;
  if (ende - beginn < MINDESTENS_DANACH) return pruefung(null, text + "Danach war die Runde zu schnell vorbei.");
  const anteil = positionen.map((p, i) => summe(p) / verlauf[i]);
  if (anteil[beginn] < 0.5) return pruefung(false, `${text}Du warst nur zu ${prozent(anteil[beginn], 0)} angelegt.`);
  for (const e of stand.ausfuehrungen) {       // nur nach Verkaeufen: Fallende Kurse sind kein Verstoss
    const i = stelleAb(tage, e.tag);
    if (!e.auftrag.kauf && beginn < i && i <= ende && anteil[i] < 0.5)
      return pruefung(false, `${text}Am Tag ${i} hast du verkauft und warst danach nur noch zu `
        + `${prozent(anteil[i], 0)} angelegt.`);
  }
  if (partie.tag < ende && !partie.beendet)
    return pruefung(null, `${text}Verkaufe bis Tag ${ende} nicht so viel, dass du unter 50 % fällst. Jetzt sind es `
      + `${prozent(anteil.at(-1), 0)}.`);
  return pruefung(true, `${text}Bis Tag ${ende} bist du dabeigeblieben.`);
}

// --- Verlustgrenzen --------------------------------------------------------------------------

/** {gilt: Map(nr -> Grenzkurs), unter: [{tag, nr, verkauft}]}. Bei einem Nachkauf gilt die hoehere der
    beiden Grenzen fuer den ganzen Bestand. Gezaehlt wird jeder Tag, an dem der Schlusskurs darunter liegt;
    verkauft heisst: am selben Tag erteilt. */
export function grenzen(partie, stand) {
  const { tage, positionen } = stand, { preise } = partie.rundenkurse();
  const jeTag = new Map(), gilt = new Map(), unter = [];
  for (const e of stand.ausfuehrungen) jeTag.set(e.tag, [...jeTag.get(e.tag) ?? [], e.auftrag]);
  const ganz = new Set(partie.runde.auftraege.filter(a => !a.kauf && a.betrag === null).map(a => `${a.tag} ${a.nr}`));
  for (let i = 1; i < tage.length; i++) {
    for (const a of jeTag.get(tage[i]) ?? [])
      if (a.kauf) gilt.set(a.nr, Math.max(gilt.get(a.nr) ?? 0, preise[a.nr][i] * (1 - a.grenze / 100)));
    for (const [nr, grenze] of [...gilt]) {
      if (positionen[i][nr] <= 0) gilt.delete(nr);
      else if (preise[nr][i] < grenze && i < partie.tage)                 // am letzten Tag geht nichts
        unter.push({ tag: tage[i], nr, verkauft: ganz.has(`${alsText(tage[i])} ${nr}`) });
    }
  }
  return { gilt, unter };
}

function grenze(partie, stand, wirkungen) {
  const { gilt, unter } = grenzen(partie, stand), heute = stand.tage.at(-1), { namen, beendet } = partie;
  const offen = unter.filter(u => u.tag === heute && !u.verkauft && !beendet).map(u => namen[u.nr]);
  const verpasst = unter.filter(u => !u.verkauft && (u.tag < heute || beendet)).map(u => namen[u.nr]);
  const verkauft = new Set(unter.filter(u => u.verkauft).map(u => `${alsText(u.tag)} ${u.nr}`));
  const teile = [];
  if (offen.length) teile.push(`Grenze unterschritten: ${offen.join(", ")}. Verkaufe jetzt alles davon.`);
  if (verpasst.length) teile.push(`Nicht sofort verkauft: ${eindeutig(verpasst)}.`);
  if (verkauft.size) teile.push(`${verkauft.size}-mal an der Grenze verkauft.`);
  if (gilt.size && !beendet) teile.push("Grenzen: " + [...gilt].sort((a, b) => a[0] - b[0])
    .map(([nr, kurs]) => `${namen[nr]} ${zahl(kurs)}`).join("; ") + ".");
  if (wirkungen && verkauft.size) {
    const gesamt = summe(wirkungen.filter((_, i) => {
      const a = stand.ausfuehrungen[i].auftrag;
      return !a.kauf && verkauft.has(`${a.tag} ${a.nr}`);
    }));
    teile.push(`Gegenüber Behalten bis zum Ende hat dir das ${zahl(Math.abs(gesamt))} € `
      + `${gesamt >= 0 ? "erspart" : "entgehen lassen"}.`);
  }
  if (!unter.length) teile.push(beendet ? "Keine Grenze wurde erreicht, es gab nichts zu entscheiden."
    : "Bisher wurde keine Grenze erreicht.");
  return pruefung(verpasst.length ? false : verkauft.size && !offen.length ? true : null, teile.join(" "));
}

// --- Gewinne laufen lassen -------------------------------------------------------------------

/** [[verkaufte Gewinner, Gelegenheiten], [verkaufte Verlierer, Gelegenheiten]]. Gezaehlt wird an jedem Tag,
    an dem ein Verkauf erteilt wurde: jedes Papier, dessen Wert ueber oder unter dem gezahlten Betrag lag. */
export function verkaufsquoten(stand) {
  const jeTag = new Map(), quoten = [[0, 0], [0, 0]];
  for (const { auftrag: a } of stand.ausfuehrungen)
    if (!a.kauf) jeTag.set(a.tag, (jeTag.get(a.tag) ?? new Set()).add(a.nr));
  for (const [tag, verkauft] of jeTag) {
    const i = stelleAb(stand.tage, tagAus(tag) + 1) - 1;
    stand.positionen[i].forEach((wert, nr) => {
      const einsatz = stand.einsaetze[i][nr];
      if (wert <= 0 || wert === einsatz) return;
      const q = quoten[wert > einsatz ? 0 : 1];
      q[0] += Number(verkauft.has(nr));
      q[1]++;
    });
  }
  return quoten;
}

function laufen(partie, stand) {
  const [gewinner, verlierer] = verkaufsquoten(stand);
  const n = stand.ausfuehrungen.filter(e => !e.auftrag.kauf).length;
  const text = (name, [verkauft, von]) => von ? `${name} ${verkauft} von ${von} (${prozent(verkauft / von, 0)})`
    : `${name}: keine im Bestand`;
  const alles = n ? `${n} ${n === 1 ? "Verkauf" : "Verkäufe"}. An diesen Tagen verkauft: ${text("Gewinner", gewinner)}, `
    + `${text("Verlierer", verlierer)}.` : partie.beendet ? "Du hast nichts verkauft." : "Noch kein Verkauf.";
  if (n < MINDESTVERKAEUFE) return pruefung(null, `${alles} Für ein Urteil braucht es ${MINDESTVERKAEUFE} Verkäufe.`);
  if (!gewinner[1] || !verlierer[1])
    return pruefung(null, `${alles} Ein Vergleich braucht Gewinner und Verlierer im Bestand.`);
  const gut = gewinner[0] / gewinner[1] <= verlierer[0] / verlierer[1];
  return pruefung(gut || (partie.beendet ? false : null), alles);         // laesst sich aufholen
}

// --- Regel gegen Bauchgefuehl ----------------------------------------------------------------

/** {verlauf, auftraege} der Regel in derselben Runde bis heute. Jedes Papier bekommt zu Beginn denselben Teil
    des Geldes und wirtschaftet nur damit. Gebuehren und Ausfuehrung wie fuer den Spieler. */
export function regelspieler(partie) {
  const { preise, tage } = partie.rundenkurse(), n = preise.length, r = partie.runde;
  const signal = preise.map((_, nr) => durchschnitt(partie.kurse(nr), REGELTAGE).slice(-tage.length));
  const geld = preise.map(() => r.startgeld / n), stueck = preise.map(() => 0), verlauf = [r.startgeld];
  let auftraege = 0;
  for (let i = 1; i < tage.length; i++) {
    if ((i - 1) % REGELABSTAND === 0) for (let nr = 0; nr < n; nr++) {
      const halten = signal[nr][i - 1] > 0;
      if (halten && !stueck[nr] && geld[nr] > r.gebuehr_fest) {
        stueck[nr] = (geld[nr] - r.gebuehr_fest) / (1 + r.gebuehr_anteil) / preise[nr][i];
        geld[nr] = 0;
        auftraege++;
      } else if (stueck[nr] && !halten) {
        const betrag = stueck[nr] * preise[nr][i];
        stueck[nr] = 0;
        geld[nr] = betrag - Math.min(r.gebuehr_fest + r.gebuehr_anteil * betrag, betrag);
        auftraege++;
      }
    }
    verlauf.push(summe(geld) + summe(stueck.map((s, nr) => s * preise[nr][i])));
  }
  return { verlauf, auftraege };
}

function regel(partie, stand) {
  if (!partie.beendet)
    return pruefung(null, "Die Regel spielt verdeckt mit. Ihr Ergebnis siehst du am Ende.");
  if (!stand.ausfuehrungen.length) return pruefung(null, "Du hast keinen eigenen Auftrag ausgeführt.");
  const { verlauf, auftraege } = regelspieler(partie), ende = verlauf.at(-1);
  return pruefung(true, `Vorn ${ende > stand.vermoegen ? "lag die Regel" : "lagst du"}: Sie kam mit ${auftraege} `
    + `Aufträgen auf ${zahl(ende)} € (${prozent(ende / partie.runde.startgeld - 1, 1, true)}), du auf `
    + `${zahl(stand.vermoegen)} €.`);
}

const PRUEFER = { ruhe, streuen, schwer, grenze, laufen, regel };

// --- Zugang ----------------------------------------------------------------------------------

/** undefined im freien Spiel */
export const uebung = partie => UEBUNGEN.get(partie.runde.uebung);

/** {gut, text} oder null im freien Spiel. wirkungen: siehe spielauswertung.js, erst am Ende. */
export function pruefe(partie, stand, wirkungen = null) {
  const u = uebung(partie);
  if (!u) return null;
  const ergebnis = PRUEFER[u.id](partie, stand, wirkungen);
  if (!partie.runde.aufgegeben) return ergebnis;
  return pruefung(ergebnis.gut === false ? false : null,                  // ein Verstoss bleibt einer
    `Die Runde wurde aufgegeben. ${ergebnis.text}`);
}

export function urteil(partie, { gut }) {
  if (partie.beendet) return gut === null ? "nicht gewertet" : gut ? "geschafft" : "nicht geschafft";
  return gut === null ? "läuft" : gut ? "bisher eingehalten" : "nicht mehr zu schaffen";
}

export function neueUebung(papiere, id, verdeckt, zufall = Math.random, jetzt = new Date()) {
  const u = UEBUNGEN.get(id);
  return { ...neueRunde(papiere, u.jahre, verdeckt, GEBUEHREN[u.gebuehr], zufall, jetzt), uebung: id };
}

export function erteilen(partie, nr, kauf, betrag, grund, grenze = null) {
  if (partie.runde.uebung !== "grenze" || !kauf) grenze = null;
  else if (!(grenze >= GRENZEN[0] && grenze <= GRENZEN[1]))
    throw new Error(`Die Verlustgrenze muss zwischen ${GRENZEN[0]} und ${GRENZEN[1]} % liegen.`);
  partie.erteilen(nr, kauf, betrag, grund, grenze);
}

/** Wie Partie.weiter. Mit Verlustgrenzen haelt die Zeit an, sobald eine neu unterschritten ist. */
export function weiter(partie, handelstage) {
  if (partie.runde.uebung !== "grenze") {
    partie.weiter(handelstage);
    return;
  }
  const darunter = () => {
    const stand = partie.stand();
    return new Set(grenzen(partie, stand).unter.filter(u => u.tag === stand.tage.at(-1)).map(u => u.nr));
  };
  let vorher = darunter();
  for (let i = 0; i < handelstage; i++) {
    partie.weiter(1);
    const jetzt = darunter();
    if (partie.beendet || [...jetzt].some(nr => !vorher.has(nr))) return;
    vorher = jetzt;
  }
}
