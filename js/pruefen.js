// Datenqualitaet pruefen, Gegenstueck zu kurse/qualitaet.py. Ohne Anzeige; korrigiert nichts.
import { alsDatum, untereinheit } from "./rechnen.js";
import { datum, zahl } from "./zahlen.js";

export const ARTEN = { luecke: "Lücke", fehlt: "Fehlender Handelstag", sprung: "Tagessprung",
  gleich: "Gleiche Kurse", nullkurs: "Kurs ≤ 0", spanne: "Hoch/Tief unstimmig",
  veraltet: "Veraltet", abweichung: "Abweichung" };
const SPRUNG_PROZENT = 20, SPRUNG_PUNKTE = 1, GLEICHE_KURSE = 5;

const iso = tag => alsDatum(tag).toISOString().slice(0, 10);

function median(x) {
  const s = [...x].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** [[erste, letzte Stelle]] zusammenhaengender Stellen, fuer die wahr(i) gilt */
function laeufe(n, wahr) {
  const liste = [];
  let anfang = null;
  for (let i = 0; i <= n; i++) {
    if (i < n && wahr(i)) anfang ??= i;
    else if (anfang !== null) { liste.push([anfang, i - 1]); anfang = null; }
  }
  return liste;
}

/** Tage, an denen die Mehrheit der Reihen einer Boerse Kurse hat und sich einer bewegt */
export function boersentage(reihen) {
  reihen = reihen.filter(s => s.tage.length > 1);
  const da = new Map(), bewegt = new Set();
  for (const { tage, schluss } of reihen) tage.forEach((t, i) => {
    da.set(t, (da.get(t) ?? 0) + 1);
    if (i && schluss[i] !== schluss[i - 1]) bewegt.add(t);
  });
  return [...da.keys()].sort((a, b) => a - b).filter(t => bewegt.has(t)
    && da.get(t) > reihen.filter(s => t >= s.tage[0] && t <= s.tage[s.tage.length - 1]).length / 2);
}

/** [{datum, art, text}] fuer eine Reihe. k: {tage, schluss, bereinigt, hoch, tief};
    handelstage: Boersentage anderer Papiere */
export function pruefeReihe(k, art, heute, handelstage) {
  const { tage: t, schluss: c, bereinigt, hoch, tief } = k, n = t.length, befunde = [];
  if (!n) return befunde;
  const melde = (tag, art, text) => befunde.push({ datum: iso(tag), art, text });
  // Monats- und Quartalsreihen haben groessere normale Abstaende
  const abstand = t.slice(1).map((tag, i) => tag - t[i]);
  const ueblich = n > 1 ? median(abstand) : 1, taeglich = ueblich <= 4;
  const grenze = taeglich ? 6 : 2.5 * ueblich;             // Weihnachten: 6 Tage sind normal
  abstand.forEach((tage, i) => {
    if (tage > grenze) melde(t[i + 1], "luecke",
      `${tage} Kalendertage ohne Kurs, letzter davor am ${datum(t[i])}`);
  });
  if (heute - t[n - 1] > (taeglich ? 10 : 4 * ueblich))
    melde(t[n - 1], "veraltet", `Letzter Kurs ist ${heute - t[n - 1]} Tage alt`);
  const eigene = new Set(t), innen = handelstage.filter(x => x > t[0] && x < t[n - 1]);
  for (const [a, b] of laeufe(innen.length, i => !eigene.has(innen[i]))) {
    const bis = b > a ? ` bis ${datum(innen[b])} (${b - a + 1} Tage)` : "";
    melde(innen[a], "fehlt", `Kein Kurs${bis}, aber andere Papiere dieser Börse wurden gehandelt`);
  }
  if (art === "zins") {
    for (let i = 1; i < n; i++) if (Math.abs(c[i] - c[i - 1]) > SPRUNG_PUNKTE)
      melde(t[i], "sprung", `${zahl(c[i] - c[i - 1])} Prozentpunkte an einem Tag`);
    return befunde;
  }
  c.forEach((w, i) => { if (w <= 0) melde(t[i], "nullkurs", `Schlusskurs ${zahl(w)}`); });
  for (let i = 1; i < n; i++) {
    if (!(bereinigt[i] > 0 && bereinigt[i - 1] > 0)) continue;
    const r = (bereinigt[i] / bereinigt[i - 1] - 1) * 100;
    if (Math.abs(r) > SPRUNG_PROZENT)
      melde(t[i], "sprung", `${r > 0 ? "+" : ""}${zahl(r, 1)} % an einem Tag`);
  }
  for (const [a, b] of laeufe(n, i => i > 0 && c[i] === c[i - 1]))
    if (b - a + 2 >= GLEICHE_KURSE) melde(t[a - 1], "gleich",
      `${b - a + 2} Tage bis ${datum(t[b])} immer ${zahl(c[a], 4)}`);
  const falsch = i => {                  // fehlende Werte sind NaN und fallen nie auf
    const spiel = Math.abs(c[i]) * 1e-4;                   // Rundung der Quelle
    return c[i] > hoch[i] + spiel || c[i] < tief[i] - spiel || hoch[i] < tief[i] - spiel;
  };
  for (const [a, b] of laeufe(n, falsch)) {
    const bis = b > a ? ` (und ${b - a} weitere Tage bis ${datum(t[b])})` : "";
    melde(t[a], "spanne", `Schluss ${zahl(c[a], 4)}, Tief ${zahl(tief[a], 4)}, Hoch ${zahl(hoch[a], 4)}${bis}`);
  }
  return befunde;
}

/** [text, befunde]: Reihe b gegen die bevorzugte Reihe a desselben Papiers */
function abgleich(a, b, kurse, grenze, grenzeZins) {
  const [wa, ta] = untereinheit(a.waehrung), [wb, tb] = untereinheit(b.waehrung);
  if (wa !== wb) return ["nicht verglichen, verschiedene Währungen "
    + `(${a.waehrung || "unbekannt"}, ${b.waehrung || "unbekannt"}).`, []];
  const zins = a.art === "zins", g = zins ? grenzeZins : grenze;
  const [einheit, stellen] = zins ? ["Prozentpunkte", 3] : ["%", 2];
  const x = kurse(a.id), y = kurse(b.id), dort = new Map(y.tage.map((t, i) => [t, y.schluss[i] * ta / tb]));
  const d = [];
  x.tage.forEach((t, i) => {
    if (!dort.has(t) || (!zins && x.schluss[i] === 0)) return;
    const w = dort.get(t) - x.schluss[i];
    d.push([t, zins ? w : w / x.schluss[i] * 100]);
  });
  if (!d.length) return ["keine gemeinsamen Tage.", []];
  const betrag = d.map(([, w]) => Math.abs(w)), auffaellig = d.filter(([, w]) => Math.abs(w) > g);
  let text = `${d.length} gemeinsame Tage, ${auffaellig.length} über ${zahl(g)} ${einheit}; `
    + `mittlere Abweichung ${zahl(median(betrag), stellen)}, größte `
    + `${zahl(betrag.reduce((p, q) => Math.max(p, q), 0), stellen)} ${einheit}.`;
  if (a.boerse && b.boerse && a.boerse !== b.boerse)
    text += " Verschiedene Börsen: Unterschiede sind normal.";
  return [text, auffaellig.map(([t, w]) => ({ datum: iso(t), art: "abweichung",
    text: `${w > 0 ? "+" : ""}${zahl(w, stellen)} ${einheit} gegenüber ${a.quelle}:${a.symbol}` }))];
}

/** {befunde, texte} fuer ein Papier oder alle (papierId null), neueste zuerst.
    papiere: Map(papier_id -> [reihe]); kurse(id) und vermerke(id) lesen aus der Datenbank */
export function pruefe(papiere, kurse, vermerke, heute, papierId, grenze, grenzeZins = 0.05) {
  const alle = [...papiere.values()].flat(), befunde = [], texte = [];
  for (const [id, reihen] of papiere) {
    if (papierId !== null && id !== papierId) continue;
    for (const r of reihen) {
      const andere = alle.filter(x => r.boerse && x.boerse === r.boerse && x.quelle !== "csv"
        && x.papier_id !== r.papier_id).map(x => kurse(x.id));
      const gefunden = pruefeReihe(kurse(r.id), r.art, heute, boersentage(andere));
      const name = `${r.quelle}:${r.symbol}`, erste = reihen[0];
      if (r !== erste) {
        const [text, mehr] = abgleich(erste, r, kurse, grenze, grenzeZins);
        texte.push(`${r.name}: ${name} gegen ${erste.quelle}:${erste.symbol}: ${text}`);
        gefunden.push(...mehr);
      }
      const geprueft = vermerke(r.id);
      for (const b of gefunden) befunde.push({ ...b, papier_id: id, papier: r.name, reihe: name,
        geprueft: geprueft.has(`${b.datum}|${b.art}`), notiz: geprueft.get(`${b.datum}|${b.art}`) ?? null });
    }
  }
  befunde.sort((a, b) => a.datum < b.datum ? 1 : a.datum > b.datum ? -1 : 0);
  return { befunde, texte };
}
