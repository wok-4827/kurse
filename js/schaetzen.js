// Statistische Modelle, Gegenstueck zu kurse/modelle.py. Ohne Anzeige.
// Die Rechenwege folgen statsmodels (OLS mit Newey-West, ADF, KPSS) und arch (GARCH), die es im
// Browser nicht gibt; tests/test_webseite_modelle.py vergleicht die Ergebnisse.
import { abTag, alsDatum, minusMonate, mittel, renditen, streuung, tagAus } from "./rechnen.js";

export const TAKTE = { woche: ["Wochen", 60, 4], monat: ["Monate", 36, 3] };  // Name, Mindestzahl, HAC-Lags
export const HOECHSTENS = 5;             // erklaerende Groessen
export const JAHRE = 20;                 // Schwankung und Stationaritaet: juengere Historie
export const AUSBLICK = 20;
const HANDELSTAGE = 252;

const juengste = s => s.tage.length ? abTag(s, minusMonate(s.tage[s.tage.length - 1], JAHRE * 12)) : s;

// --- Verteilungen ---------------------------------------------------------------

const LANCZOS = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
  1.5056327351493116e-7];

/** Logarithmus der Gammafunktion fuer x >= 0,5 */
function lnGamma(x) {
  const t = x + 6.5;
  let summe = LANCZOS[0];
  for (let i = 1; i < 9; i++) summe += LANCZOS[i] / (x - 1 + i);
  return 0.5 * Math.log(2 * Math.PI) + (x - 0.5) * Math.log(t) - t + Math.log(summe);
}

/** Regularisierte unvollstaendige Betafunktion, Kettenbruch nach Lentz */
function betaAnteil(a, b, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - betaAnteil(b, a, 1 - x);
  const klein = 1e-300, faktor = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b)
    + a * Math.log(x) + b * Math.log1p(-x)) / a;
  let c = 1, d = 1 / Math.max(1 - (a + b) * x / (a + 1), klein), h = d;
  for (let m = 1; m < 1000; m++) {
    let davor = h;
    for (const z of [m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m)),
      -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1))]) {
      d = 1 / (1 + z * d || klein);
      c = 1 + z / c || klein;
      davor = h;
      h *= d * c;
    }
    if (Math.abs(h - davor) < 1e-15 * Math.abs(h)) break;
  }
  return faktor * h;
}

/** p-Wert eines t-Werts, beidseitig */
export const tWahrscheinlichkeit = (t, fg) => betaAnteil(fg / 2, 0.5, fg / (fg + t * t));

/** t-Wert, den 5 % der Faelle beidseitig ueberschreiten */
export function tGrenze(fg) {
  let a = 0, b = 1000;
  for (let i = 0; i < 100; i++) {
    const m = (a + b) / 2;
    if (tWahrscheinlichkeit(m, fg) > 0.05) a = m; else b = m;
  }
  return (a + b) / 2;
}

/** Verteilungsfunktion der Normalverteilung, ueber die unvollstaendige Gammafunktion */
export function normal(x) {
  const z = x * x / 2, vor = Math.exp(-z) * Math.sqrt(z / Math.PI);
  let rand;                              // Wahrscheinlichkeit jenseits von |x|, beide Seiten
  if (z < 1.5) {
    let glied = 2, summe = 2;
    for (let n = 1; n < 100; n++) { glied *= z / (n + 0.5); summe += glied; }
    rand = 1 - vor * summe;
  } else {
    let b = z + 0.5, c = 1e300, d = 1 / b, h = d;
    for (let i = 1; i < 500; i++) {
      const a = -i * (i - 0.5);
      b += 2;
      d = 1 / (a * d + b);
      c = b + a / c;
      h *= d * c;
      if (Math.abs(d * c - 1) < 1e-15) break;
    }
    rand = vor * h;
  }
  return x > 0 ? 1 - rand / 2 : rand / 2;
}

// --- Kleinste Quadrate ------------------------------------------------------------

function skalar(x, y) {
  let summe = 0;
  for (let i = 0; i < x.length; i++) summe += x[i] * y[i];
  return summe;
}

/** Nimmt jeder Spalte die Anteile der vorigen: {q: Einheitsvektoren, r: r[k][j]} */
function zerlege(spalten) {
  const q = [], r = [];
  for (const spalte of spalten) {
    const v = Float64Array.from(spalte), zeile = q.map(() => 0);
    for (let mal = 0; mal < 2; mal++)    // zweimal, sonst bleibt Rundungsrauschen
      q.forEach((e, j) => {
        const d = skalar(e, v);
        zeile[j] += d;
        for (let i = 0; i < v.length; i++) v[i] -= d * e[i];
      });
    const laenge = Math.sqrt(skalar(v, v));
    q.push(v.map(w => w / laenge));
    r.push([...zeile, laenge]);
  }
  return { q, r };
}

// --- Regression -------------------------------------------------------------------

/** Wirtschaftsdaten nach Wissensstand: je Veroeffentlichung der Wert des juengsten Zeitraums.
    werte: Map(periode -> Map(bekannt_am -> wert)); ohne bekanntes Datum bleiben sie aussen vor */
export function bekannterVerlauf(werte) {
  const meldungen = [...werte].flatMap(([periode, f]) =>
    [...f].filter(([tag]) => tag).map(([tag, wert]) => ({ tag, periode, wert })));
  meldungen.sort((a, b) => a.tag < b.tag ? -1 : a.tag > b.tag ? 1
    : a.periode < b.periode ? -1 : a.periode > b.periode ? 1 : 0);
  const verlauf = new Map();
  let juengster = "";
  for (const { tag, periode, wert } of meldungen) if (periode >= juengster) {
    juengster = periode;
    verlauf.set(tagAus(tag), wert);
  }
  return { tage: [...verlauf.keys()], werte: [...verlauf.values()] };
}

// Zeitraeume fortlaufend gezaehlt; Tag 1 (02.01.1970) war ein Freitag
const nummer = {
  woche: tag => Math.ceil((tag - 1) / 7),
  monat: tag => { const d = alsDatum(tag); return d.getUTCFullYear() * 12 + d.getUTCMonth(); },
};
const letzterTag = {
  woche: n => n * 7 + 1,
  monat: n => Date.UTC(Math.floor(n / 12), n % 12 + 1, 0) / 86400000,
};
const inPunkten = art => art === "zins" || art === "wirtschaft";

/** Gemeinsame Aenderungen je Woche oder Monat, nur volle Zeitraeume: {tage, spalten}.
    reihen: [{s, art}]; zins und wirtschaft in Prozentpunkten, sonst Prozent */
export function aenderungen(reihen, takt) {
  const bis = Math.min(...reihen.filter(r => r.art !== "wirtschaft").map(({ s }) => s.tage[s.tage.length - 1]));
  const nr = nummer[takt], ende = nr(bis);
  const teile = reihen.map(({ s, art }) => {
    const letzte = new Map(), aus = new Map();
    s.tage.forEach((t, i) => { if (t <= bis) letzte.set(nr(t), s.werte[i]); });
    if (art === "wirtschaft" && letzte.size) {             // bis zur naechsten Meldung gilt der letzte
      let wert;
      for (let n = Math.min(...letzte.keys()); n <= ende; n++) letzte.set(n, wert = letzte.get(n) ?? wert);
    }
    for (const [n, wert] of letzte) {
      const davor = letzte.get(n - 1);
      if (davor === undefined) continue;
      const d = inPunkten(art) ? wert - davor : (wert / davor - 1) * 100;
      if (Number.isFinite(d)) aus.set(n, d);
    }
    return aus;
  });
  const gemeinsam = [...teile[0].keys()].filter(n => letzterTag[takt](n) <= bis
    && teile.every(x => x.has(n))).sort((a, b) => a - b);
  return { tage: gemeinsam.map(letzterTag[takt]), spalten: teile.map(x => gemeinsam.map(n => x.get(n))) };
}

/** Erklaert die Aenderungen von ziel {s, art} durch groessen [{name, s, art}]; Newey-West-Fehler.
    {zeilen: [{name, art, wert, von, bis, p}], r2, anzahl, von, bis, verwandt: [name]} */
export function regression(ziel, groessen, takt) {
  if (groessen.length < 1 || groessen.length > HOECHSTENS)
    throw new Error(`Bitte 1 bis ${HOECHSTENS} Größen wählen.`);
  if ([ziel, ...groessen].some(g => !g.s.tage.length))
    throw new Error("Zu einer der Größen gibt es keine Daten.");
  const [name, mindestens, lags] = TAKTE[takt];
  const { tage, spalten: [y, ...x] } = aenderungen([ziel, ...groessen], takt), n = tage.length;
  if (n < mindestens)
    throw new Error(`Nur ${n} gemeinsame ${name}, nötig sind mindestens ${mindestens}.`);
  const breite = x.map(streuung);
  breite.forEach((b, i) => {
    if (b < 1e-9) throw new Error(`„${groessen[i].name}“ hat sich im gemeinsamen Zeitraum nicht verändert.`);
  });
  const { q, r } = zerlege(x.map((s, i) => { const m = mittel(s); return s.map(w => (w - m) / breite[i]); }));
  if (r.some((zeile, k) => zeile[k] < 1e-6 * Math.sqrt(n)))
    throw new Error("Einige Größen enthalten dieselbe Information. Bitte eine abwählen.");
  // Kehrwert der Dreiecksmatrix: um[j][m] mit m >= j
  const k = x.length, um = x.map(() => new Array(k).fill(0));
  for (let m = 0; m < k; m++) {
    um[m][m] = 1 / r[m][m];
    for (let j = m - 1; j >= 0; j--) {
      let summe = 0;
      for (let l = j + 1; l <= m; l++) summe += r[l][j] * um[l][m];
      um[j][m] = -summe / r[j][j];
    }
  }
  const my = mittel(y), yc = y.map(w => w - my), anteile = q.map(e => skalar(e, yc));
  const rest = yc.map((w, i) => w - q.reduce((s, e, j) => s + anteile[j] * e[i], 0));
  const fg = n - k - 1, grenze = tGrenze(fg);
  const zeilen = groessen.map((g, j) => {
    const wert = skalar(um[j], anteile) / breite[j];
    const einfluss = rest.map((e, i) => e * q.reduce((s, spalte, m) => s + um[j][m] * spalte[i], 0));
    let varianz = skalar(einfluss, einfluss);
    for (let l = 1; l <= lags; l++)
      varianz += 2 * (1 - l / (lags + 1)) * skalar(einfluss.slice(l), einfluss.slice(0, n - l));
    const fehler = Math.sqrt(varianz) / breite[j];
    return { name: g.name, art: g.art, wert, von: wert - grenze * fehler, bis: wert + grenze * fehler,
      p: tWahrscheinlichkeit(wert / fehler, fg) };
  });
  return { zeilen, r2: 1 - skalar(rest, rest) / skalar(yc, yc), anzahl: n, von: tage[0], bis: tage[n - 1],
    verwandt: groessen.filter((g, j) => (n - 1) * skalar(um[j], um[j]) > 10).map(g => g.name) };
}

// --- Schwankung ---------------------------------------------------------------------

/** Kleinster Wert von f nach Nelder und Mead, mit Neustarts; null, wenn die Suche nicht endet */
function minimiere(f, start, schritte) {
  const n = start.length;
  let bester = { x: start, f: f(start) };
  for (let lauf = 0; lauf < 12; lauf++) {
    const ecke = x => ({ x, f: f(x) });
    let ecken = [bester, ...schritte.map((s, i) => ecke(bester.x.map((w, j) => i === j ? w + s : w)))];
    for (let mal = 0; mal < 3000; mal++) {
      ecken.sort((a, b) => a.f - b.f);
      if (ecken[n].f - ecken[0].f < 1e-9) break;
      const mitte = start.map((_, j) => ecken.slice(0, n).reduce((s, e) => s + e.x[j], 0) / n);
      const hin = t => ecke(mitte.map((m, j) => m + t * (ecken[n].x[j] - m)));
      const neu = hin(-1);
      if (neu.f < ecken[0].f) {
        const weiter = hin(-2);
        ecken[n] = weiter.f < neu.f ? weiter : neu;
      } else if (neu.f < ecken[n - 1].f) ecken[n] = neu;
      else {
        const naeher = hin(neu.f < ecken[n].f ? -0.5 : 0.5);
        if (naeher.f < Math.min(neu.f, ecken[n].f)) ecken[n] = naeher;
        else ecken = ecken.map((e, i) => i ? ecke(e.x.map((w, j) => (w + ecken[0].x[j]) / 2)) : e);
      }
    }
    ecken.sort((a, b) => a.f - b.f);
    const besser = bester.f - ecken[0].f;
    bester = ecken[0];
    if (lauf && besser < 1e-7) return Number.isFinite(bester.f) ? bester : null;
  }
  return null;
}

/** GARCH(1,1) mit Student-t-Verteilung auf Tagesrenditen der letzten Jahre:
    {tage, werte: Volatilitaet p.a. in %, ausblick, spanne, durchschnitt, halbwertszeit, guete} */
export function garch(reihe) {
  const s = juengste(reihe);
  if (s.werte.length < 1000 || s.werte.some(w => w <= 0)) throw new Error(
    "Für dieses Modell sind mindestens 1.000 positive Tageskurse nötig, etwa vier Jahre.");
  const roh = renditen(s.werte).map(w => w * 100), massstab = streuung(roh);
  if (massstab < 1e-6) throw new Error("Der Kurs bewegt sich nicht.");
  const r = Float64Array.from(roh, w => w / massstab), n = r.length, schnitt = mittel(r);
  // Startwert der Varianz: gewichteter Schnitt der ersten 75 Tage
  let anfang = 0, gewichte = 0;
  for (let i = 0, g = 1; i < 75; i++, g *= 0.94) { anfang += g * (r[i] - schnitt) ** 2; gewichte += g; }
  anfang /= gewichte;
  // Gesucht wird ohne Grenzen: ln omega, ln(1 - Traegheit), Aufteilung, ln(Freiheitsgrade - 2,05)
  const lies = ([mu, o, t, a, f]) => {
    const traegheit = -Math.expm1(Math.min(t, 0)), alpha = traegheit / (1 + Math.exp(-a));
    return { mu, omega: Math.exp(Math.min(Math.max(o, Math.log(1e-8)), Math.log(10))), alpha,
      beta: traegheit - alpha, nu: Math.min(2.05 + Math.exp(f), 500), traegheit };
  };
  const guete = x => {                   // negative Log-Likelihood
    const { mu, omega, alpha, beta, nu } = lies(x);
    let v = anfang, q = anfang, summe = 0;
    for (let i = 0; i < n; i++) {
      v = omega + alpha * q + beta * v;
      q = (r[i] - mu) ** 2;
      summe += Math.log(v) + (nu + 1) * Math.log1p(q / (v * (nu - 2)));
    }
    return summe / 2 - n * (lnGamma((nu + 1) / 2) - lnGamma(nu / 2) - Math.log(Math.PI * (nu - 2)) / 2);
  };
  // Es kann mehrere oertliche Maxima geben: je Traegheit vom besten Startpunkt aus suchen
  let ergebnis = null;
  for (const t of [0.2, 0.9, 0.98, 0.99999]) {
    let start = null, wert = Infinity;
    for (const alpha of [0.01, 0.04, 0.09, 0.15]) for (const o of [1 - t, 0.01, 0.0001]) {
      const x = [schnitt, Math.log(o), Math.log(1 - t), Math.log(alpha / (t - alpha)), Math.log(4)], g = guete(x);
      if (g < wert) { start = x; wert = g; }
    }
    const fund = start && minimiere(guete, start, [0.02, 0.5, 0.5, 0.3, 0.3]);
    if (fund && (!ergebnis || fund.f < ergebnis.f)) ergebnis = fund;
  }
  if (!ergebnis) throw new Error("Das Modell lässt sich an diese Reihe nicht anpassen.");
  const { mu, omega, alpha, beta, traegheit } = lies(ergebnis.x), jahr = Math.sqrt(HANDELSTAGE) * massstab;
  const werte = [], ausblick = [];
  let v = anfang, q = anfang, summe = 0;
  for (let i = 0; i < n; i++) {
    v = omega + alpha * q + beta * v;
    q = (r[i] - mu) ** 2;
    werte.push(Math.sqrt(v) * jahr);
  }
  v = omega + alpha * q + beta * v;
  for (let i = 0; i < AUSBLICK; i++, v = omega + traegheit * v) {
    summe += v;
    ausblick.push(Math.sqrt(v) * jahr);
  }
  return { tage: s.tage.slice(1), werte, ausblick, spanne: Math.sqrt(summe) * massstab, durchschnitt: jahr,
    halbwertszeit: traegheit > 0 && traegheit < 0.9999 ? Math.log(0.5) / Math.log(traegheit) : null,
    guete: -ergebnis.f };
}

// --- Stationaritaet --------------------------------------------------------------------

// Naeherung nach MacKinnon (1994, 2010): [Wechsel, kleinster, groesster t-Wert, unten, oben]
const MACKINNON = {
  c: [-1.61, -18.83, 2.74, [2.1659, 1.4412, 0.038269], [1.7339, 0.93202, -0.12745, -0.010368]],
  ct: [-2.89, -16.18, 0.7, [3.2512, 1.6047, 0.049588], [2.5261, 0.61654, -0.37956, -0.060285]],
};

/** p-Wert des erweiterten Dickey-Fuller-Tests; Zahl der Verzoegerungen nach AIC.
    trend: "c" nur Konstante, "ct" auch gleichmaessiger Trend */
export function adf(x, trend) {
  const d = x.slice(1).map((w, i) => w - x[i]), n = x.length;
  const hoechstens = Math.min(Math.floor(n / 2) - trend.length - 1, Math.ceil(12 * (n / 100) ** 0.25));
  const baue = verzoegerungen => {
    const ab = verzoegerungen, m = d.length - ab, spalte = f => Float64Array.from({ length: m }, (_, i) => f(i));
    return { y: spalte(i => d[ab + i]), niveau: spalte(i => x[ab + i]),
      fest: [spalte(() => 1), ...trend === "ct" ? [spalte(i => i + 1)] : []],
      davor: Array.from({ length: verzoegerungen }, (_, j) => spalte(i => d[ab + i - j - 1])) };
  };
  // Je weitere Verzoegerung schrumpft die Restsumme um den Anteil der neuen Spalte
  const alle = baue(hoechstens), { q } = zerlege([...alle.fest, alle.niveau, ...alle.davor]);
  let rest = skalar(alle.y, alle.y), beste = 0, bestes = Infinity;
  q.forEach((e, i) => {
    rest -= skalar(e, alle.y) ** 2;
    const verzoegerung = i - trend.length;
    if (verzoegerung < 0) return;
    const aic = alle.y.length * Math.log(rest / alle.y.length) + 2 * (i + 1);
    if (aic < bestes) { bestes = aic; beste = verzoegerung; }
  });
  const wahl = baue(beste), z = zerlege([...wahl.fest, ...wahl.davor, wahl.niveau]).q;
  const anteile = z.map(e => skalar(e, wahl.y));
  const quadrate = anteile.reduce((s, a) => s - a * a, skalar(wahl.y, wahl.y));
  const t = anteile[anteile.length - 1] / Math.sqrt(quadrate / (wahl.y.length - z.length));
  const [wechsel, kleinster, groesster, unten, oben] = MACKINNON[trend];
  if (t > groesster) return 1;
  if (t < kleinster) return 0;
  return normal((t <= wechsel ? unten : oben).reduceRight((s, c) => s * t + c, 0));
}

/** p-Wert des KPSS-Tests zwischen 0,01 und 0,1; Verzoegerungen nach Hobijn u. a. (1998) */
export function kpss(x, trend) {
  const n = x.length, m = mittel(x), mt = (n - 1) / 2;
  let oben = 0, unten = 0;
  if (trend === "ct") x.forEach((w, i) => { oben += (i - mt) * (w - m); unten += (i - mt) ** 2; });
  const steigung = trend === "ct" ? oben / unten : 0;
  const e = Float64Array.from(x, (w, i) => w - m - steigung * (i - mt));
  const produkt = i => skalar(e.subarray(i), e.subarray(0, n - i));
  let s0 = produkt(0) / n, s1 = 0;
  for (let i = 1; i <= Math.trunc(n ** (2 / 9)); i++) {
    const p = produkt(i) / (n / 2);
    s0 += p; s1 += i * p;
  }
  const lags = Math.min(Math.trunc(1.1447 * ((s1 / s0) ** 2) ** (1 / 3) * n ** (1 / 3)), n - 1);
  let varianz = produkt(0), lauf = 0, summe = 0;
  for (let i = 1; i <= lags; i++) varianz += 2 * produkt(i) * (1 - i / (lags + 1));
  for (const w of e) { lauf += w; summe += lauf * lauf; }
  const wert = summe / n / varianz, p = [0.1, 0.05, 0.025, 0.01];
  const grenzen = trend === "ct" ? [0.119, 0.146, 0.176, 0.216] : [0.347, 0.463, 0.574, 0.739];
  if (wert <= grenzen[0]) return p[0];
  const i = grenzen.findIndex(g => wert < g);
  return i < 0 ? p[3]
    : p[i - 1] + (p[i] - p[i - 1]) * (wert - grenzen[i - 1]) / (grenzen[i] - grenzen[i - 1]);
}

function urteil(p) {
  const dafuer = p.adf < 0.05, dagegen = p.kpss < 0.05;
  return dafuer && !dagegen ? "stationär" : dagegen && !dafuer ? "nicht stationär" : "nicht eindeutig";
}

/** Prueft das Niveau (Kurse logarithmiert, mit Trend) und die taeglichen Aenderungen:
    [{name, adf, kpss, urteil}] */
export function stationaritaet(reihe, zins) {
  const { werte } = juengste(reihe);
  if (werte.length < 250 || (!zins && werte.some(w => w <= 0)))
    throw new Error("Nötig sind mindestens 250 Tageswerte, bei Kursen alle positiv.");
  if (new Set(werte).size < 10) throw new Error("Die Reihe bewegt sich zu wenig.");
  const niveau = zins ? werte : werte.map(Math.log);
  return [[zins ? "Zinssatz" : "Kurs", niveau, zins ? "c" : "ct"],
    [zins ? "Tägliche Änderung" : "Tagesrendite", niveau.slice(1).map((w, i) => w - niveau[i]), "c"]]
    .map(([name, x, trend]) => {
      const p = { name, adf: adf(x, trend), kpss: kpss(x, trend) };
      return { ...p, urteil: urteil(p) };
    });
}
