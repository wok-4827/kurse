// Reiter Modelle eines Papiers, Gegenstueck zu kurse/modellansicht.py.
import { bereinigte, beschriftet, breiteTabelle, el, haken, hinweis, rechneSpaeter, vergleicheNamen,
  zeitkurve, zustand } from "./bausteine.js";
import { AUSBLICK, bekannterVerlauf, garch, HOECHSTENS, JAHRE, regression, stationaritaet }
  from "./schaetzen.js";
import { datum, mitVorzeichen, pWert, zahl } from "./zahlen.js";
import { REIHEN } from "./wirtschaft.js";

const EINHEIT = { zins: "Prozentpunkt", wirtschaft: "Prozentpunkt" };
const ERKLAERUNG = {
  "stationär": "Schwankt um ein festes Niveau. Damit lässt sich rechnen.",
  "nicht stationär": "Hat kein festes Niveau. Direkt verglichen entstehen leicht Scheinzusammenhänge, "
    + "daher rechnet die App mit Änderungen.",
  "nicht eindeutig": "Die beiden Tests widersprechen sich.",
};
const MODELLE = { regression: "Regression", schwankung: "Schwankung (GARCH)", stationaer: "Stationarität" };
const wahl = { modell: "regression", takt: "woche", groessen: new Set() };

export function modellseite(r, k) {
  const s = { tage: k.tage, werte: k.bereinigt }, ort = el("div");
  const zeige = () => {
    if (wahl.modell === "regression") ort.replaceChildren(...regressionsseite(r, s));
    else if (wahl.modell === "schwankung" && r.art === "zins")
      ort.replaceChildren(hinweis("Für Zinsreihen nicht sinnvoll."));
    else {
      const ergebnis = el("div");
      ort.replaceChildren(ergebnis);
      rechneSpaeter(ergebnis, () => wahl.modell === "schwankung" ? schwankung(garch(s))
        : stationaer(stationaritaet(s, r.art === "zins")));
    }
  };
  // erst zeichnen, wenn der Reiter in der Seite steht
  queueMicrotask(zeige);
  return [beschriftet("Modell", Object.entries(MODELLE), wahl.modell, w => { wahl.modell = w; zeige(); }), ort];
}

// --- Regression -------------------------------------------------------------------

/** Wirtschaftsdaten, einmal gelesen */
function wirtschaft() {
  if (!zustand.puffer.has("wirtschaft")) zustand.puffer.set("wirtschaft", zustand.db.wirtschaft());
  return zustand.puffer.get("wirtschaft");
}

/** Waehlbare Groessen: Map(Schluessel -> {name, art, lies}) */
function groessen(r) {
  const liste = new Map([...zustand.papiere.values()].map(x => x[0])
    .filter(x => x.papier_id !== r.papier_id).sort(vergleicheNamen)
    .map(x => [`papier:${x.papier_id}`, { name: x.name, art: x.art, id: x.id, lies: () => bereinigte(x.id) }]));
  for (const [, , quelle, code] of REIHEN) {               // nur mit bekannten Veroeffentlichungen
    const w = quelle === "fred" && wirtschaft().find(x => x.quelle === quelle && x.code === code);
    if (w) liste.set(`wirtschaft:${code}`, { name: w.name, art: "wirtschaft", id: w.id,
      lies: () => bekannterVerlauf(w.werte) });
  }
  return liste;
}

function regressionsseite(r, s) {
  const alle = groessen(r), ergebnis = el("div"), felder = new Map();
  const gewaehlt = () => [...alle.keys()].filter(x => wahl.groessen.has(x));
  const titel = el("summary"), takt = beschriftet("Änderungen je", [["woche", "Woche"], ["monat", "Monat"]],
    wahl.takt, w => { wahl.takt = w; neu(); });
  const taktfeld = takt.querySelector("select");
  function neu() {
    const jetzt = gewaehlt(), monatlich = jetzt.some(x => alle.get(x).art === "wirtschaft");
    titel.textContent = `Erklärende Größen (${jetzt.length} von höchstens ${HOECHSTENS})`;
    if (monatlich) wahl.takt = "monat";
    taktfeld.value = wahl.takt;
    taktfeld.disabled = monatlich;
    for (const [x, feld] of felder)
      feld.querySelector("input").disabled = jetzt.length >= HOECHSTENS && !wahl.groessen.has(x);
    if (!jetzt.length) {
      ergebnis.auftrag = null;
      ergebnis.replaceChildren(hinweis("Wähle oben eine oder mehrere Größen."));
      return;
    }
    rechneSpaeter(ergebnis, () => {
      const namen = new Set(), liste = jetzt.map(x => {
        const g = alle.get(x), name = namen.has(g.name) ? `${g.name} (${g.id})` : g.name;
        namen.add(name);
        return { name, art: g.art, s: g.lies() };
      });
      return [...monatlich ? [hinweis("Bei Wirtschaftsdaten ist nur der Monat der Veröffentlichung bekannt, "
        + "daher gilt der Monatstakt.", true)] : [],
      ...regressionstext(r, regression({ s, art: r.art }, liste, wahl.takt))];
    });
  }
  for (const [x, g] of alle) felder.set(x, haken(g.name, wahl.groessen.has(x), an => {
    if (an) wahl.groessen.add(x); else wahl.groessen.delete(x);
    neu();
  }));
  const offen = !gewaehlt().length;
  neu();
  return [el("details", { open: offen }, titel, el("div", { className: "wahlliste" }, ...felder.values())),
    takt, ergebnis];
}

function regressionstext(r, e) {
  const ziel = r.art === "zins" ? "Prozentpunkte" : "%", je = z => `1 ${EINHEIT[z.art] ?? "%"}`;
  const takt = wahl.takt === "woche" ? "Wochen" : "Monate";
  const texte = [`Die gewählten Größen erklären zusammen ${zahl(e.r2 * 100, 0)} % der Schwankungen von `
    + `${r.name} (R²).`];
  const belegt = e.zeilen.filter(z => z.p < 0.05);
  if (belegt.length) {
    const z = belegt.reduce((a, b) => b.p < a.p ? b : a);
    texte.push(`Beispiel: Stieg ${z.name} um ${je(z)}, war ${r.name} im selben Zeitraum im Schnitt um `
      + `${zahl(Math.abs(z.wert))} ${ziel} ${z.wert > 0 ? "höher" : "niedriger"}, bei sonst gleichen `
      + "übrigen Größen.");
  } else texte.push("Für keine der Größen ist eine Wirkung statistisch belegt.");
  if (e.verwandt.length) texte.push("Schwer zu trennen, weil sie fast gleich laufen: "
    + `${e.verwandt.join(", ")}. Einzelwerte mit Vorsicht lesen.`);
  texte.push("Jede Reihe in ihrer eigenen Währung. Ein Zusammenhang ist kein Beweis für eine Ursache und "
    + "keine Vorhersage.");
  return [breiteTabelle(["Größe", "Wirkung", "95 %-Bereich", "p-Wert", "Belegt"], e.zeilen.map(z =>
    [`${z.name} (je ${je(z)})`, `${mitVorzeichen(z.wert)} ${ziel}`, `${zahl(z.von)} bis ${zahl(z.bis)}`,
      pWert(z.p), z.p < 0.05 ? "ja" : "nein"])),
  hinweis(`${e.anzahl} ${takt}, ${datum(e.von)} bis ${datum(e.bis)}`, true), ...texte.map(t => el("p", {}, t))];
}

// --- Schwankung und Stationaritaet ----------------------------------------------------

function schwankung(e) {
  const heute = e.werte[e.werte.length - 1], spaeter = e.ausblick[AUSBLICK - 1];
  return [...zeitkurve("Geschätzte Schwankung (Volatilität p.a.)", e, w => `${zahl(w, 1)} %`),
    el("p", {}, `Zuletzt ${zahl(heute, 1)} %, in ${AUSBLICK} Handelstagen erwartet ${zahl(spaeter, 1)} %, `
      + `tatsächlicher Durchschnitt der Jahre ${zahl(e.durchschnitt, 1)} %. In den nächsten ${AUSBLICK} `
      + "Handelstagen bleibt die Kursänderung nach diesem Modell in etwa zwei von drei Fällen innerhalb von "
      + `±${zahl(e.spanne, 1)} %. ` + (e.halbwertszeit ? "Eine Unruhe ist nach rund "
        + `${zahl(Math.max(e.halbwertszeit, 1), 0)} Handelstagen zur Hälfte abgeklungen. ` : "")
      + "Das beschreibt nur das Risiko, nicht die Richtung."),
    hinweis(`GARCH(1,1), höchstens die letzten ${JAHRE} Jahre`, true)];
}

function stationaer(pruefungen) {
  const kpss = p => p <= 0.01 ? "≤ 0,01" : p >= 0.1 ? "≥ 0,10" : zahl(p, 3);
  return [breiteTabelle(["Reihe", "ADF (p-Wert)", "KPSS (p-Wert)", "Ergebnis"],
    pruefungen.map(p => [p.name, pWert(p.adf), kpss(p.kpss), p.urteil])),
  ...pruefungen.map(p => el("p", {}, `${p.name}: ${p.urteil}. ${ERKLAERUNG[p.urteil]}`)),
  hinweis("ADF: Ein kleiner p-Wert spricht für Stationarität. KPSS: Ein kleiner p-Wert spricht dagegen. "
    + "Kurse sind logarithmiert und um einen gleichmäßigen Trend bereinigt geprüft. "
    + `Höchstens die letzten ${JAHRE} Jahre.`, true)];
}
