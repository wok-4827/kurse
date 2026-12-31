// Spielstaende auf diesem Geraet, Sicherung als Datei und zurueck. Die Datei liest auch der Mac:
// kurse/spielaustausch.py, dort steht der Aufbau noch einmal als Pruefung.
import { gespeicherteSpiele, speichereSpiele } from "./daten.js";
import { UEBUNGEN } from "./spieluebungen.js";

export const DATEINAME = "iphone-spiele.json";
const KENNUNG = "kursapp-spiel", VERSION = 1;

/** Runden, aelteste zuerst; geaendert: seit der letzten Sicherung */
export const spiele = { runden: [], geaendert: false };

export async function liesSpiele() {
  Object.assign(spiele, await gespeicherteSpiele() ?? {});
}

async function schreibe() {
  try {
    await speichereSpiele({ runden: spiele.runden, geaendert: spiele.geaendert });
  } catch (e) {
    throw new Error("Der Spielstand ließ sich nicht speichern. Ist auf dem iPhone noch Platz frei?");
  }
}

export function merke() {
  spiele.geaendert = true;
  return schreibe();
}

export const sicherung = () => JSON.stringify(
  { app: KENNUNG, version: VERSION, gesichert: new Date().toISOString(), runden: spiele.runden }, null, 1);

/** Oeffnet das Teilen-Menue ("In Dateien sichern"); wo es das nicht gibt, wird die Datei geladen.
    false, wenn abgebrochen. */
export async function sichere() {
  const datei = new File([sicherung()], DATEINAME, { type: "application/json" });
  if (navigator.canShare?.({ files: [datei] })) {
    try {
      await navigator.share({ files: [datei] });
    } catch (e) {
      if (e.name === "AbortError") return false;
      throw new Error("Die Spielstände ließen sich nicht sichern. Bitte noch einmal versuchen.");
    }
  } else {
    const verweis = document.createElement("a");
    verweis.href = URL.createObjectURL(datei);
    verweis.download = DATEINAME;
    verweis.click();
    setTimeout(() => URL.revokeObjectURL(verweis.href), 60000);
  }
  spiele.geaendert = false;
  await schreibe();
  return true;
}

const istTag = t => /^\d{4}-\d\d-\d\d$/.test(t) && !Number.isNaN(Date.parse(t));
const istZahl = w => Number.isFinite(w) && w >= 0;

function gueltig(r) {
  return /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(r.angelegt_am)
    && [r.start, r.heute, r.ende].every(istTag) && r.start <= r.heute && r.heute <= r.ende
    && [r.jahre, r.startgeld, r.gebuehr_fest, r.gebuehr_anteil].every(istZahl)
    && (r.uebung === null || UEBUNGEN.has(r.uebung))
    && r.papiere.length > 1 && r.papiere.every(p => p.length === 3 && p.every(t => typeof t === "string"))
    && r.auftraege.every(a => istTag(a.tag) && a.tag >= r.start && a.tag <= r.heute
      && Number.isInteger(a.nr) && a.nr >= 0 && a.nr < r.papiere.length && typeof a.grund === "string"
      && typeof a.kauf === "boolean" && (istZahl(a.betrag) || a.betrag === null && !a.kauf)
      && (r.uebung !== "grenze" || !a.kauf || istZahl(a.grenze)));
}

/** Nimmt Runden aus einer Sicherung auf und gibt deren Anzahl zurueck. Von zwei Fassungen derselben
    Runde bleibt die, in der mehr Zeit vergangen ist. */
export async function uebernimm(text) {
  let daten, brauchbar = false;
  try {
    daten = JSON.parse(text);
    brauchbar = daten.app === KENNUNG && (daten.version > VERSION || daten.runden.every(gueltig));
  } catch (e) { /* wird gleich gemeldet */ }
  if (!brauchbar) throw new Error("Das ist keine unbeschädigte Sicherung der Spielstände.");
  if (daten.version > VERSION) throw new Error("Die Sicherung ist neuer als diese Seite. "
    + "Bitte zuerst die Seite bei GitHub erneuern.");
  const weiter = (a, b) => a.heute > b.heute || a.heute === b.heute && a.aufgegeben && !b.aufgegeben;
  let anzahl = 0;
  for (const r of daten.runden) {
    const i = spiele.runden.findIndex(x => x.angelegt_am === r.angelegt_am);
    if (i >= 0 && !weiter(r, spiele.runden[i])) continue;
    spiele.runden.splice(i < 0 ? spiele.runden.length : i, 1, r);
    anzahl++;
  }
  spiele.runden.sort((a, b) => a.angelegt_am < b.angelegt_am ? -1 : 1);
  if (anzahl) await merke();
  return anzahl;
}
