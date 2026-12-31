// Ereignisstudie und auffaellige Tage bei Wikipedia, Gegenstueck zu kurse/ereignisse.py und
// kurse/aufmerksamkeit.py. Ohne Anzeige.
import { mittel, stelleAb, streuung } from "./rechnen.js";
import { tGrenze, tWahrscheinlichkeit } from "./schaetzen.js";

const SCHAETZTAGE = 250;
export const RAND = 10;                  // Tage vor und nach dem Ereignis im Verlauf
export const WENIGE = 10;                // darunter ist ein Durchschnitt kaum belastbar

const quadratsumme = x => x.reduce((s, w) => s + w * w, 0);

/** Tagesrenditen auf den Tagen; an Feiertagen des Marktes gilt der letzte Kurs, hoechstens 7 Tage alt */
function marktrenditen(tage, markt) {
  const kurse = tage.map(t => {
    const i = stelleAb(markt.tage, t + 1) - 1;
    return i >= 0 && t - markt.tage[i] <= 7 ? markt.werte[i] : NaN;
  });
  return kurse.map((w, i) => i ? w / kurse[i - 1] - 1 : NaN);
}

/** s, markt: bereinigte Kurse; tage: Ereignistage; von/bis: Fenster in Handelstagen. Ungewoehnlich
    ist die Rendite minus das, was nach den 250 Handelstagen vorher zu erwarten war: laut
    Marktmodell oder, ohne Markt, die eigene Durchschnittsrendite. */
export function studie(s, tage, markt, von, bis) {
  if (von > bis || Math.max(Math.abs(von), Math.abs(bis)) > RAND) throw new Error("Ungültiges Zeitfenster.");
  if (!s.werte.length || s.werte.some(w => w <= 0)) throw new Error("Keine verwendbaren Kurse.");
  const n = s.tage.length, r = s.werte.map((w, i) => i ? w / s.werte[i - 1] - 1 : NaN);
  const m = markt ? marktrenditen(s.tage, markt) : null;
  const einzel = [], verlaeufe = [], gesehen = new Set();
  let bevorstehend = 0, ohneHistorie = 0;
  for (const tag of [...tage].sort((a, b) => a - b)) {
    const p = stelleAb(s.tage, tag);
    if (p + Math.max(bis, 0) >= n) { bevorstehend++; continue; }
    if (gesehen.has(p)) continue;
    gesehen.add(p);
    const a = p - RAND - SCHAETZTAGE;    // das Fenster selbst verfaelscht die Schaetzung nicht
    if (a < 1 || s.tage[p] - tag > 7 || m?.slice(a, p + bis + 1).some(Number.isNaN)) {
      ohneHistorie++;
      continue;
    }
    const y = r.slice(a, p - RAND), my = mittel(y);
    let alpha = my, beta = 0, freiheit = SCHAETZTAGE - 1;
    const x = m?.slice(a, p - RAND);
    if (m) {
      const mx = mittel(x), quadrate = quadratsumme(x.map(w => w - mx));
      if (x.some(w => w !== x[0])) beta = x.reduce((z, w, i) => z + (w - mx) * (y[i] - my), 0) / quadrate;
      alpha = my - beta * mx;
      freiheit--;
    }
    const rest = y.map((w, i) => w - alpha - (m ? beta * x[i] : 0));
    const ungewoehnlich = Array.from({ length: 2 * RAND + 1 }, (_, i) => {
      const k = p - RAND + i;
      return k < n ? r[k] - alpha - (m ? beta * m[k] : 0) : NaN;
    });
    const rendite = ungewoehnlich.slice(RAND + von, RAND + bis + 1).reduce((z, w) => z + w, 0);
    const ueblich = Math.sqrt(quadratsumme(rest) / freiheit * (bis - von + 1));
    einzel.push({ ereignistag: tag, handelstag: s.tage[p], rendite, ueblich, stelle: p,
      auffaellig: Math.abs(rendite) > 1.96 * ueblich });
    verlaeufe.push(ungewoehnlich);
  }
  if (!einzel.length) throw new Error("Kein auswertbares Ereignis"
    + (bevorstehend ? `: ${bevorstehend} noch nicht abgeschlossen` : "")
    + (ohneHistorie ? `${bevorstehend ? "," : ":"} ${ohneHistorie} ohne ausreichende Kurshistorie davor` : "")
    + ".");
  const x = einzel.map(e => e.rendite), schnitt = mittel(x), breite = x.length > 1 ? streuung(x) : NaN;
  let p = NaN, unten = NaN, oben = NaN;
  if (breite > 1e-12) {
    const fehler = breite / Math.sqrt(x.length), spiel = tGrenze(x.length - 1) * fehler;
    p = tWahrscheinlichkeit(schnitt / fehler, x.length - 1);
    [unten, oben] = [schnitt - spiel, schnitt + spiel];
  }
  // Der Verlauf beginnt vor dem ersten Tag bei 0; je Tag der Schnitt der Ereignisse, die ihn kennen
  const verlauf = { tage: [-RAND - 1], werte: [0] };
  for (let i = 0; i <= 2 * RAND; i++) {
    const da = verlaeufe.map(v => v[i]).filter(w => !Number.isNaN(w));
    verlauf.tage.push(i - RAND);
    verlauf.werte.push(verlauf.werte[i] + (da.length ? mittel(da) : 0));
  }
  return { einzel, verlauf, mittel: schnitt, von: unten, bis: oben, streuung: breite,
    ueblich: Math.sqrt(mittel(einzel.map(e => e.ueblich ** 2))), p, bevorstehend, ohneHistorie,
    ueberlappend: einzel.filter((e, i) => i && e.stelle - einzel[i - 1].stelle <= bis - von).length };
}

// --- Aufmerksamkeit -----------------------------------------------------------------

export const WOCHEN = 8;                 // Vergleich mit demselben Wochentag davor
const MINDESTENS = 10;                   // uebliche Abrufe, darunter ist das Vielfache Zufall

/** Abrufe im Verhaeltnis zum Median desselben Wochentags der letzten 8 Wochen davor */
export function vielfaches({ tage, werte }) {
  const aus = { tage: [], werte: [] }, davor = Array.from({ length: 7 }, () => []);
  tage.forEach((t, i) => {
    const liste = davor[t % 7];
    if (liste.length === WOCHEN) {
      const s = [...liste].sort((a, b) => a - b), ueblich = (s[WOCHEN / 2 - 1] + s[WOCHEN / 2]) / 2;
      if (ueblich >= MINDESTENS) { aus.tage.push(t); aus.werte.push(werte[i] / ueblich); }
      liste.shift();
    }
    liste.push(werte[i]);
  });
  return aus;
}

/** Auffaellige Tage; aufeinander folgende bilden eine Phase: [{beginn, tage, hoechstes, abrufe}] */
export function phasen(s, v, schwelle) {
  const liste = [], abrufe = new Map(s.tage.map((t, i) => [t, s.werte[i]]));
  v.tage.forEach((t, i) => {
    if (v.werte[i] < schwelle) return;
    let phase = liste[liste.length - 1];
    if (!phase || phase.beginn + phase.tage !== t)
      liste.push(phase = { beginn: t, tage: 0, hoechstes: -Infinity, abrufe: 0 });
    phase.tage++;
    if (v.werte[i] > phase.hoechstes) Object.assign(phase, { hoechstes: v.werte[i], abrufe: abrufe.get(t) });
  });
  return liste;
}

/** [Schnitt der absoluten Tagesrendite an diesen Tagen, an den uebrigen, Zahl der Tage] */
export function kursbewegung({ tage, werte }, auffaellig) {
  const an = [], sonst = [];
  for (let i = 1; i < tage.length; i++)
    (auffaellig.has(tage[i]) ? an : sonst).push(Math.abs(werte[i] / werte[i - 1] - 1));
  return [mittel(an), mittel(sonst), an.length];
}
