// Depots vom Mac ansehen: Bestand, Verlauf, Tagebuch, Auftraege. Nur lesen, gerechnet hat schon der Mac
// (kurse/depotkopie.py). Texte wie in kurse/depotansicht.py und kurse/tagebuchansicht.py.
import { auswahl, el, hinweis, kopf, legende, zustand } from "./bausteine.js";
import { Chart } from "./chart.js";
import { datum, euro, kursstellen, prozent, zahl } from "./zahlen.js";

let gewaehlt = null;                     // id des gezeigten Depots

function depots() {
  if (!zustand.puffer.has("depots")) zustand.puffer.set("depots", zustand.db.depots());
  return zustand.puffer.get("depots");
}

const heute = () => {
  const d = new Date();
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
};

/** "schluss", "grenze", "termin" oder null. Der Termin kann seit dem Speichern am Mac erreicht sein. */
export const anlass = (e, tag = heute()) =>
  e.anlass ?? (e.nachsehen && e.termin !== null && e.termin <= tag ? "termin" : null);

const KURZ = { schluss: "verkauft", grenze: "Verlustgrenze", termin: "Termin" };
const anlasstext = e => ({
  schluss: () => `Abgeschlossen am ${datum(e.schluss)}: Stimmte dein Grund?`,
  grenze: () => `Verlustgrenze von ${zahl(e.grenze, 0)} % am ${datum(e.unterschritten)} unterschritten: Verkaufen, `
    + "wie du es dir vorgenommen hast? Sonst notiere, warum nicht.",
  termin: () => `Termin ${datum(e.termin)}: Stimmt dein Grund noch?`,
})[anlass(e)]();

const offene = d => (d.tagebuch ?? []).filter(e => anlass(e));

/** Umschalter ueber beiden Bereichen des Spiels; leer, solange es am Mac kein Depot gibt */
export function spielbereiche(aktiv) {
  if (!depots().length) return [];
  const n = depots().reduce((summe, d) => summe + offene(d).length, 0);
  return [el("nav", { className: "reiter", "aria-label": "Bereiche des Spiels" },
    ...[["spiel", "Zeitreise"], ["depot", "Depot"]].map(([ziel, name]) => {
      const k = el("button", { type: "button", "aria-pressed": String(ziel === aktiv) },
        ziel === "depot" && n ? `${name} (${n})` : name);
      k.onclick = () => { location.hash = ziel; };
      return k;
    }))];
}

export function depotseite(ort) {
  kopf("Börsenspiel");
  const alle = depots();
  if (!alle.length) {
    ort.replaceChildren(hinweis("In dieser Datenbank steckt kein Depot.\n\nLege es am Mac im Börsenspiel an, klicke "
      + "dort auf „Für iPhone speichern …“ und lade die Datei hier unter „Papiere“ neu."));
    return;
  }
  const d = alle.find(x => x.id === gewaehlt) ?? alle[0], teile = spielbereiche("depot");
  gewaehlt = d.id;
  if (alle.length > 1) teile.push(el("div", { className: "feld" }, auswahl("Depot",
    alle.map(x => [x.id, `${x.name} · ${x.beendet ? "beendet" : "läuft"} · seit ${datum(x.beginn)}`]), d.id,
    w => { gewaehlt = Number(w); depotseite(ort); })));
  else teile.push(el("h2", {}, d.name));
  if (d.fehler) teile.push(hinweis(`${d.fehler} Lade es am Mac im Depot mit „Fehlendes laden“ nach.`));
  else teile.push(...uebersicht(d), ...bestandsteil(d), ...verlaufsteil(d), ...tagebuchteil(d), ...auftragsteil(d));
  teile.push(hinweis("Handeln und notieren kannst du am Mac. Neues erscheint hier, sobald du dort aktualisiert "
    + "oder fürs iPhone gespeichert und die Datei neu geladen hast.", true));
  ort.replaceChildren(...teile);
}

function vergleichstext(d) {
  if (d.bis === d.beginn) return "Noch gibt es keinen Schlusskurs nach dem Beginn.";
  if (!d.vergleich) return "Ohne Vergleich";
  const v = d.vergleich.vermoegen, abstand = Math.round((d.vermoegen - v) * 100) / 100;
  return `Vergleich ${d.vergleich.name}: ${euro(v)} (${prozent(v / d.startgeld - 1, 1, true)}), du liegst `
    + (abstand ? `${euro(Math.abs(abstand))} ${abstand > 0 ? "darüber" : "darunter"}` : "gleichauf");
}

function uebersicht(d) {
  const offen = offene(d);
  return [el("div", { className: "lage" }, el("span", {}, `${d.beendet ? "Beendet" : "Stand"} ${datum(d.bis)}`),
    el("b", {}, `${euro(d.vermoegen)} (${prozent(d.vermoegen / d.startgeld - 1, 1, true)})`),
    el("small", {}, `Bargeld ${euro(d.bargeld)} · Gebühren bisher ${euro(d.gebuehren)}`)),
  el("p", {}, vergleichstext(d)),
  ...offen.length ? [el("p", { className: "uebung" }, el("b", {}, "Im Tagebuch nachsehen: "),
    offen.map(e => `${e.name} (${KURZ[anlass(e)]})`).join(", "))] : []];
}

function bestandsteil(d) {
  const zeilen = d.bestand.map(b => {
    const k = el("button", { type: "button" }, el("span", { className: "name" }, b.name),
      el("span", { className: "rechts" }, b.kurs === null ? "–" : `${zahl(b.kurs, kursstellen(b.kurs))} €`),
      el("small", {}, (b.wert ? `${euro(b.wert)} (${euro(b.gewinn, true)})` : "nicht im Bestand")
        + (b.wartet.length ? ` · ${b.wartet.join(", ")} wartet` : "")),
      el("small", { className: "rechts" }, b.veraenderung === null ? "–" : prozent(b.veraenderung, 2, true)));
    k.disabled = !zustand.papiere.has(b.papier);
    k.onclick = () => { location.hash = `papier/${b.papier}`; };
    return el("li", {}, k);
  });
  return [el("h2", {}, "Bestand"), zeilen.length ? el("ul", { className: "liste" }, ...zeilen)
    : hinweis("Zurzeit ist kein Papier im Depot.")];
}

function verlaufsteil(d) {
  if (d.tage.length < 2) return [];
  const kurven = d.verlaeufe.map((v, i) => ({ ...v, farbe: `--f${i + 1}` }));
  const l = legende(d.tage, kurven, w => euro(w)), chart = new Chart("Vermögen seit Beginn des Depots", i => l.zeige(i));
  chart.setze(d.tage, kurven);
  return [el("h2", {}, "Vermögen"), l.element, chart.flaeche];
}

function bilanztext(d) {
  if (!d.tagebuch.length) return "Sobald dein erster Kauf ausgeführt ist, steht er hier mit deinem Grund.";
  const [gut, pech, glueck, schlecht] = d.bilanz, n = gut + pech + glueck + schlecht;
  return n ? `Abgeschlossen und beurteilt: ${n}. Grund stimmte: ${gut}-mal Gewinn, ${pech}-mal Verlust (Pech). Grund `
      + `stimmte nicht: ${glueck}-mal Gewinn (Glück), ${schlecht}-mal Verlust.`
    : "Nach dem Verkauf beurteilst du jeden Grund ein letztes Mal. Hier steht dann, wie oft deine Gründe stimmten "
      + "und wie oft nur Glück oder Pech im Spiel war.";
}

function eintrag(e) {
  const zeile = text => el("span", {}, text), grund = anlass(e);
  return el("li", {}, el("b", {}, `${e.name}, gekauft am ${datum(e.tag)} für ${euro(e.betrag)}`),
    zeile(`${e.schluss === null ? "Gewinn bisher" : "Gewinn"}: ${euro(e.gewinn, true)}`),
    zeile(`Dein Grund: ${e.grund}`), ...e.irrtum ? [zeile(`Irrtum, wenn: ${e.irrtum}`)] : [],
    ...e.grenze ? [zeile(`Verlustgrenze: ${zahl(e.grenze, 0)} % unter dem Kaufkurs`)] : [],
    ...e.notizen.map(n => zeile(`${datum(n.tag)}: Grund stimmt${n.stimmt ? "" : " nicht"}. ${n.text}`)),
    ...grund ? [el("b", {}, anlasstext(e))]
      : e.schluss !== null ? [el("small", {}, `Abgeschlossen am ${datum(e.schluss)}`)]
        : e.termin !== null ? [el("small", {}, `Wieder nachsehen am ${datum(e.termin)}`)] : []);
}

const tagebuchteil = d => [el("h2", {}, "Tagebuch"), hinweis(bilanztext(d)),
  ...d.tagebuch.length ? [el("ul", { className: "befunde" }, ...d.tagebuch.map(eintrag))] : []];

function auftragsteil(d) {
  if (!d.auftraege.length) return [];
  return [el("h2", {}, "Aufträge"), el("ul", { className: "befunde" }, ...[...d.auftraege].reverse().map(a =>
    el("li", {}, el("b", {}, `${a.kauf ? "Kauf" : "Verkauf"} ${a.name}, ${a.betrag === null ? "alles" : euro(a.betrag)}`),
      el("span", {}, a.grund), el("small", {}, `Erteilt ${datum(a.erteilt)} · `
        + (a.tag === null ? "wartet" : `ausgeführt ${datum(a.tag)} · Gebühr ${euro(a.gebuehr)}`)))))];
}
