// Berechnungen, Gegenstueck zu kurse/analyse.py. Ohne Anzeige.
// Eine Reihe ist {tage: [...], werte: [...]}; tage zaehlt ab dem 01.01.1970.
// Aendert sich hier oder in Python etwas, muessen beide Fassungen angepasst werden:
// tests/test_webseite.py im Projekt kursapp vergleicht sie.

const MS_JE_TAG = 86400000;

export const tagAus = text => Date.parse(text.slice(0, 10) + "T00:00:00Z") / MS_JE_TAG;
export const alsDatum = tag => new Date(tag * MS_JE_TAG);

/** Wie pd.DateOffset(months=n): der Tag wird am Monatsende gekuerzt. */
export function minusMonate(tag, n) {
  const d = alsDatum(tag);
  const ziel = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - n, 1));
  const letzter = new Date(Date.UTC(ziel.getUTCFullYear(), ziel.getUTCMonth() + 1, 0)).getUTCDate();
  ziel.setUTCDate(Math.min(d.getUTCDate(), letzter));
  return ziel.getTime() / MS_JE_TAG;
}

/** Erste Stelle, deren Tag nicht vor `tag` liegt. */
export function stelleAb(tage, tag) {
  let a = 0, b = tage.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (tage[m] < tag) a = m + 1; else b = m;
  }
  return a;
}

/** Stelle des naechstgelegenen Tags; bei Gleichstand der fruehere. */
export function naechsteStelle(tage, tag) {
  const i = stelleAb(tage, tag);
  if (i === 0) return 0;
  if (i === tage.length) return i - 1;
  return tag - tage[i - 1] <= tage[i] - tag ? i - 1 : i;
}

export function abTag(reihe, tag) {
  const i = stelleAb(reihe.tage, tag);
  return { tage: reihe.tage.slice(i), werte: reihe.werte.slice(i) };
}

export function renditen(werte) {
  const r = new Array(Math.max(werte.length - 1, 0));
  for (let i = 1; i < werte.length; i++) r[i - 1] = werte[i] / werte[i - 1] - 1;
  return r;
}

export function mittel(x) {
  let summe = 0;
  for (const w of x) summe += w;
  return summe / x.length;
}

/** Summen der Potenzen 2, 3 und 4 der Abweichungen vom Mittel. */
function momente(x) {
  const m = mittel(x);
  let m2 = 0, m3 = 0, m4 = 0;
  for (const w of x) {
    const d = w - m, q = d * d;
    m2 += q; m3 += q * d; m4 += q * q;
  }
  return [m2, m3, m4];
}

export const streuung = x => Math.sqrt(momente(x)[0] / (x.length - 1));

/** Schiefe und Exzess-Kurtosis, wie pandas um die Stichprobengroesse berichtigt. */
export function schiefeKurtosis(x) {
  const n = x.length, [m2, m3, m4] = momente(x);
  if (m2 === 0) return [0, 0];
  return [n * Math.sqrt(n - 1) / (n - 2) * m3 / m2 ** 1.5,
    n * (n + 1) * (n - 1) / ((n - 2) * (n - 3)) * m4 / (m2 * m2)
      - 3 * (n - 1) ** 2 / ((n - 2) * (n - 3))];
}

export function drawdown(werte) {
  let hoch = -Infinity;
  return werte.map(w => { hoch = Math.max(hoch, w); return w / hoch - 1; });
}

/** Fuer Kursreihen (nicht fuer Zinsen). */
export function kennzahlen({ tage, werte }) {
  const n = werte.length;
  if (n < 30 || werte.some(w => w <= 0)) throw new Error("Mindestens 30 positive Werte nötig");
  const jahre = (tage[n - 1] - tage[0]) / 365.25;
  const r = renditen(werte), jeJahr = r.length / jahre;
  const vola = streuung(r) * Math.sqrt(jeJahr);
  const dd = drawdown(werte);
  let tief = 0;
  for (let i = 1; i < n; i++) if (dd[i] < dd[tief]) tief = i;
  const [schiefe, kurtosis] = schiefeKurtosis(r);
  return {
    jahre, rendite: (werte[n - 1] / werte[0]) ** (1 / jahre) - 1, vola,
    sharpe: vola ? mittel(r) * jeJahr / vola : NaN,
    drawdown: dd[tief], tiefAm: tage[tief], schiefe, kurtosis,
  };
}

/** {jahr, rendite, vollstaendig} je Kalenderjahr, aeltestes zuerst; siehe analyse.jahresrenditen */
export function jahresrenditen({ tage, werte }, diesesJahr) {
  const letzte = new Map();
  tage.forEach((t, i) => letzte.set(alsDatum(t).getUTCFullYear(), werte[i]));
  const erstes = alsDatum(tage[0]).getUTCFullYear(), ende = alsDatum(tage[tage.length - 1]);
  const liste = [];
  for (let jahr = erstes; jahr <= ende.getUTCFullYear(); jahr++) {
    const basis = jahr === erstes ? werte[0] : letzte.get(jahr - 1) ?? NaN;
    liste.push({ jahr, rendite: (letzte.get(jahr) ?? NaN) / basis - 1, vollstaendig: jahr !== erstes });
  }
  if (ende.getUTCFullYear() === diesesJahr
      || (ende.getUTCMonth() + 1) * 100 + ende.getUTCDate() < 1224)
    liste[liste.length - 1].vollstaendig = false;
  return liste;
}

/** Rendite, Volatilitaet p.a. und Sharpe ueber die letzten `fenster` Kalendertage:
    {tage, rendite, vola, sharpe}; siehe analyse.rollierend */
export function rollierend({ tage, werte }, fenster) {
  const aus = { tage: [], rendite: [], vola: [], sharpe: [] };
  const jahre = fenster / 365.25, r = renditen(werte);     // r[i - 1] gehoert zu Tag i
  let a = 0;                             // letzter Kurs bis zum Beginn des Fensters
  for (let i = stelleAb(tage, tage[0] + fenster); i < tage.length; i++) {
    const davor = tage[i] - fenster;
    while (tage[a + 1] <= davor) a++;
    let rendite = werte[i] / werte[a] - 1;
    if (fenster > 366) rendite = (1 + rendite) ** (1 / jahre) - 1;
    const n = i - a;                     // Renditen der Tage a + 1 bis i
    let vola = NaN, sharpe = NaN;
    if (n >= 20) {
      let summe = 0, quadrate = 0;
      for (let k = a; k < i; k++) summe += r[k];
      const m = summe / n;
      for (let k = a; k < i; k++) quadrate += (r[k] - m) ** 2;
      vola = Math.sqrt(quadrate / (n - 1)) * Math.sqrt(n / jahre);
      if (vola > 1e-9) sharpe = m * (n / jahre) / vola;
    }
    aus.tage.push(tage[i]); aus.rendite.push(rendite); aus.vola.push(vola); aus.sharpe.push(sharpe);
  }
  return aus;
}

/** Wie np.quantile; sortiert: aufsteigend */
export function quantil(sortiert, q) {
  const ort = (sortiert.length - 1) * q, i = Math.floor(ort), t = ort - i;
  const a = sortiert[i], b = sortiert[Math.min(i + 1, sortiert.length - 1)];
  return t < 0.5 ? a + (b - a) * t : b - (b - a) * (1 - t);
}

/** [VaR, CVaR] fuer einen Tag als positive Verluste, aus der Historie */
export function varCvar({ werte }, niveau) {
  if (werte.length < 251 || werte.some(w => w <= 0))
    throw new Error("Mindestens 250 Tagesrenditen aus positiven Kursen nötig.");
  // Gerundet, sonst trennt Rundungsrauschen gleiche Verluste
  const r = renditen(werte).map(x => Math.round(x * 1e12) / 1e12).sort((a, b) => a - b);
  const grenze = quantil(r, 1 - niveau);
  return [-grenze, -mittel(r.filter(x => x <= grenze))];
}

const BREITEN = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20];

/** Balken der Tagesrenditen in Prozent, wie Histogramm in kurse/charts.py */
export function histogramm(anteile, marken = []) {         // marken: Anteile, die sichtbar bleiben
  const r = anteile.map(x => x * 100).sort((a, b) => a - b), eigene = marken.map(m => m * 100);
  const von = Math.min(quantil(r, 0.001), ...eigene), bis = Math.max(quantil(r, 0.999), ...eigene);
  const breite = BREITEN.find(b => (bis - von) / b <= 60) ?? 50;
  const unten = Math.floor(von / breite);
  const oben = Math.max(Math.ceil(bis / breite), unten + 1);
  const kanten = Array.from({ length: oben - unten + 1 }, (_, i) => (unten + i) * breite);
  const grenzen = kanten.map(k => stelleAb(r, k));
  while (r[grenzen[oben - unten]] === kanten[oben - unten]) grenzen[oben - unten]++;
  const anzahl = grenzen.slice(1).map((g, i) => g - grenzen[i]);
  return { kanten, anzahl, aussen: r.length - anzahl.reduce((a, b) => a + b, 0),
    kleinste: r[0], groesste: r[r.length - 1] };
}

// --- Mehrere Reihen ---------------------------------------------------------
// reihen ist eine Map(papier_id -> Reihe)

/** Freitag derselben Woche; Tag 1 (02.01.1970) war ein Freitag */
const wochenende = tag => tag + (((1 - tag) % 7) + 7) % 7;

/** Letzter Wert je Woche: Map(Freitag -> Wert) */
function wochen({ tage, werte }) {
  const w = new Map();
  for (let i = 0; i < tage.length; i++) w.set(wochenende(tage[i]), werte[i]);
  return w;
}

/** Aenderung je Woche; fehlt die Woche davor, gibt es keine. zins: Differenz statt Anteil */
function wochenaenderung(reihe, zins) {
  const w = wochen(reihe), aus = new Map();
  for (const [ende, wert] of w) {
    const davor = w.get(ende - 7);
    if (davor !== undefined) aus.set(ende, zins ? wert - davor : wert / davor - 1);
  }
  return aus;
}

/** Gemeinsame Wochenaenderungen: {tage, spalten: [[...]]} */
function gemeinsameWochen(reihen, arten) {
  const teile = [...reihen].map(([p, s]) => wochenaenderung(s, arten.get(p) === "zins"));
  const tage = [...teile[0].keys()].filter(t => teile.every(x => x.has(t)));
  if (tage.length < 30) throw new Error("Zu wenig gemeinsamer Zeitraum");
  return { tage, spalten: teile.map(x => tage.map(t => x.get(t))) };
}

function kovarianz(x, y) {
  const mx = mittel(x), my = mittel(y);
  let summe = 0;
  for (let i = 0; i < x.length; i++) summe += (x[i] - mx) * (y[i] - my);
  return summe / (x.length - 1);
}

function pearson(x, y) {
  const k = kovarianz(x, y) / Math.sqrt(kovarianz(x, x) * kovarianz(y, y));
  return Number.isFinite(k) ? Math.min(1, Math.max(-1, k)) : NaN;
}

/** {matrix, anzahl} aus Wochenaenderungen, Reihenfolge wie in reihen */
export function korrelation(reihen, arten) {
  const { tage, spalten } = gemeinsameWochen(reihen, arten);
  return { matrix: spalten.map(x => spalten.map(y => pearson(x, y))), anzahl: tage.length };
}

/** Korrelation zweier Reihen ueber jeweils die letzten 52 Wochenaenderungen */
export function rollierendeKorrelation(reihen, arten, anzahl = 52) {
  const { tage, spalten: [x, y] } = gemeinsameWochen(reihen, arten);
  const aus = { tage: [], werte: [] };
  for (let i = anzahl; i <= tage.length; i++) {
    const k = pearson(x.slice(i - anzahl, i), y.slice(i - anzahl, i));
    if (Number.isFinite(k)) { aus.tage.push(tage[i - 1]); aus.werte.push(k); }
  }
  return aus;
}

const stueck = ({ tage, werte }, a, b) => ({ tage: tage.slice(a, b), werte: werte.slice(a, b) });

/** Nur die Tage von bis bis, beide eingeschlossen */
export const ausschnitt = (s, von, bis) => stueck(s, stelleAb(s.tage, von), stelleAb(s.tage, bis + 1));

const beginnEnde = reihen => {
  const alle = [...reihen.values()];
  if (!alle.length || alle.some(s => !s.tage.length)) throw new Error("Kein gemeinsamer Zeitraum");
  return [Math.max(...alle.map(s => s.tage[0])), Math.min(...alle.map(s => s.tage[s.tage.length - 1]))];
};

/** {teile, von, bis}: gemeinsamer Zeitraum, auf Wunsch nur die letzten Monate. Jede Reihe beginnt
    mit ihrem letzten Kurs bis zum Starttag. */
export function abschnitte(reihen, monate = null) {
  let [von, bis] = beginnEnde(reihen);
  if (monate !== null) von = Math.max(von, minusMonate(bis, monate));
  if (von >= bis) throw new Error("Kein gemeinsamer Zeitraum");
  const teile = new Map();
  for (const [p, s] of reihen)
    teile.set(p, stueck(s, stelleAb(s.tage, von + 1) - 1, stelleAb(s.tage, bis + 1)));
  return { teile, von, bis };
}

/** Alle Reihen ueber dieselben Tage, Start bei 100: {tage, werte: Map(papier -> [...])}.
    An Feiertagen gilt der letzte Kurs. */
export function auf100(reihen) {
  const [von, bis] = beginnEnde(reihen);
  if (von >= bis) throw new Error("Kein gemeinsamer Zeitraum");
  const alle = new Set();
  for (const s of reihen.values()) for (const t of s.tage) if (t >= von && t <= bis) alle.add(t);
  const tage = [...alle].sort((a, b) => a - b), werte = new Map();
  for (const [p, s] of reihen) {
    let i = 0;
    const spalte = tage.map(t => {
      while (i + 1 < s.tage.length && s.tage[i + 1] <= t) i++;
      return s.werte[i];
    });
    werte.set(p, spalte.map(w => w / spalte[0] * 100));
  }
  return { tage, werte };
}

export function beta(s, markt) {
  const bis = Math.min(s.tage[s.tage.length - 1], markt.tage[markt.tage.length - 1]);
  const { spalten: [x, m] } = gemeinsameWochen(
    new Map([["s", ausschnitt(s, -Infinity, bis)], ["m", ausschnitt(markt, -Infinity, bis)]]), new Map());
  return kovarianz(x, m) / kovarianz(m, m);
}

// Yahoo nennt manche Kurse in Hundertsteln
const UNTEREINHEITEN = { GBp: ["GBP", 100], GBX: ["GBP", 100], ZAc: ["ZAR", 100], ILA: ["ILS", 100] };
/** [Waehrungscode, Teiler] */
export const untereinheit = waehrung => UNTEREINHEITEN[waehrung] ?? [waehrung, 1];

/** In EUR; ezb: Einheiten je 1 EUR. Es gilt der letzte EZB-Kurs, hoechstens 7 Tage alt. */
export function inEur({ tage, werte }, waehrung, ezb) {
  const [code, teiler] = untereinheit(waehrung);
  if (code === "EUR") return { tage, werte: werte.map(w => w / teiler) };
  const aus = { tage: [], werte: [] };
  let i = -1;
  tage.forEach((t, k) => {
    while (i + 1 < ezb.tage.length && ezb.tage[i + 1] <= t) i++;
    if (i < 0 || t - ezb.tage[i] > 7) return;
    aus.tage.push(t);
    aus.werte.push(werte[k] / teiler / ezb.werte[i]);
  });
  return aus;
}

// --- Portfolio, Gegenstueck zu kurse/portfolio.py ----------------------------

export const TOLERANZ = 1e-4;            // so weit darf die Summe der Gewichte von 1 abweichen

/** {tage, werte, anteile: Map(papier -> Anteil am letzten Tag)}; gewichte: Map(papier -> Anteil).
    Umgeschichtet wird zum Schlusskurs des letzten Handelstags eines Monats oder Jahres. */
export function entwicklung(kurse, gewichte, umschichtung) {
  const summe = [...gewichte.values()].reduce((a, b) => a + b, 0);
  if (!gewichte.size || [...gewichte.values()].some(g => !(g > 0)))
    throw new Error("Jedes Papier braucht ein Gewicht über 0.");
  if (Math.abs(summe - 1) > TOLERANZ)
    throw new Error("Die Gewichte müssen zusammen 100 % ergeben.");
  const ids = [...gewichte.keys()];
  const { tage, werte } = auf100(new Map(ids.map(p => [p, kurse.get(p)])));
  const spalten = ids.map(p => werte.get(p)), ziel = ids.map(p => gewichte.get(p) / summe);
  const abschnitt = tag => {
    const d = alsDatum(tag);
    return umschichtung === "nie" ? 0
      : umschichtung === "monatlich" ? d.getUTCFullYear() * 12 + d.getUTCMonth() : d.getUTCFullYear();
  };
  const aus = [100];
  let basis = 0, position = ziel.map(z => 100 * z);
  for (let i = 1; i < tage.length; i++) {
    if (abschnitt(tage[i]) !== abschnitt(tage[i - 1])) basis = i - 1;
    position = spalten.map((s, k) => aus[basis] * ziel[k] * s[i] / s[basis]);
    aus.push(position.reduce((a, b) => a + b, 0));
  }
  const zuletzt = aus[aus.length - 1];
  return { tage, werte: aus, anteile: new Map(ids.map((p, k) => [p, position[k] / zuletzt])) };
}

/** Map(papier -> Anteil am Gesamtrisiko) aus Wochenrenditen; negativ: daempft die Schwankung */
export function risikobeitraege(kurse, anteile) {
  const ids = [...anteile.keys()];
  const { tage, werte } = auf100(new Map(ids.map(p => [p, kurse.get(p)])));
  const ende = tage[tage.length - 1];    // die angebrochene Woche zaehlt nicht
  const wochenkurse = ids.map(p => [...wochen({ tage, werte: werte.get(p) })]
    .filter(([freitag]) => freitag <= ende));
  const spalten = ids.map(() => []);
  for (let i = 1; i < wochenkurse[0].length; i++)
    if (wochenkurse[0][i][0] - wochenkurse[0][i - 1][0] === 7)
      wochenkurse.forEach((w, k) => spalten[k].push(w[i][1] / w[i - 1][1] - 1));
  if (spalten[0].length < 30)
    throw new Error("Für den Risikobeitrag sind mindestens 30 gemeinsame Wochen nötig.");
  const g = ids.map(p => anteile.get(p));
  const einzeln = spalten.map((x, i) =>
    g[i] * spalten.reduce((summe, y, j) => summe + g[j] * kovarianz(x, y), 0));
  const varianz = einzeln.reduce((a, b) => a + b, 0);
  if (!(varianz > 0)) throw new Error("Die Papiere bewegen sich nicht.");
  return new Map(ids.map((p, i) => [p, einzeln[i] / varianz]));
}

/** {wert, einheit} gegenueber dem vorherigen Kurs; Zinsen in Prozentpunkten, sonst null. */
export function veraenderung(reihe) {
  const { kurs, kurs_davor: davor } = reihe;
  if (kurs === null || davor === null) return null;
  if (reihe.art === "zins") return { wert: kurs - davor, einheit: "Pp." };
  return davor === 0 ? null : { wert: (kurs / davor - 1) * 100, einheit: "%" };
}
