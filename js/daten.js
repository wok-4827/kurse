// Datenbank: auf dem Geraet ablegen (IndexedDB) und lesen (sql.js). Es wird nie etwas in die
// Datenbank geschrieben und nichts verschickt. sql.js laeuft im Arbeitsspeicher.
import { tagAus } from "./rechnen.js";

export const SCHEMA = 8;                 // wie VERSION in kurse/db.py
const ABLAGE = "kursapp";                // eigener Name: Seiten desselben GitHub-Kontos teilen sich
                                         // den Speicher des Browsers

// --- Ablage auf dem Geraet ------------------------------------------------

function ablage(modus, arbeit) {
  return new Promise((fertig, fehler) => {
    const anfrage = indexedDB.open(ABLAGE, 1);
    anfrage.onupgradeneeded = () => anfrage.result.createObjectStore("datei");
    anfrage.onerror = () => fehler(anfrage.error);
    anfrage.onsuccess = () => {
      const db = anfrage.result, vorgang = db.transaction("datei", modus);
      const ergebnis = arbeit(vorgang.objectStore("datei"));
      vorgang.oncomplete = () => { db.close(); fertig(ergebnis.result); };
      vorgang.onabort = vorgang.onerror = () => { db.close(); fehler(vorgang.error); };
    };
  });
}

/** {bytes, name, geladen} oder undefined */
export const gespeicherte = () => ablage("readonly", s => s.get("datenbank"));
export const speichere = eintrag => ablage("readwrite", s => s.put(eintrag, "datenbank"));
/** Spielstaende, getrennt von der Datenbank: Ein Neuladen laesst sie unberuehrt. */
export const gespeicherteSpiele = () => ablage("readonly", s => s.get("spiele"));
export const speichereSpiele = stand => ablage("readwrite", s => s.put(stand, "spiele"));

// --- Lesen ----------------------------------------------------------------

let sqljs = null;

export class Datenbank {
  /** Prueft die Datei und wirft bei einer unbrauchbaren einen Fehler mit deutschem Text. */
  static async oeffne(bytes) {
    sqljs ??= initSqlJs({ locateFile: name => new URL("../sqljs/" + name, import.meta.url).href });
    let sql;
    try {
      sql = await sqljs;
    } catch (e) {
      sqljs = null;                      // naechster Versuch laedt neu
      throw new Error("Das Leseprogramm für die Datenbank ließ sich nicht laden. "
        + "Bitte die Seite neu öffnen.");
    }
    if (new TextDecoder().decode(bytes.slice(0, 15)) !== "SQLite format 3")
      throw new Error("Das ist keine Datenbank der Kurs-App.");
    const db = new Datenbank();
    db.sql = new sql.Database(bytes);
    try {
      const version = db.wert("PRAGMA user_version");
      const papier = db.wert("SELECT COUNT(*) FROM sqlite_master WHERE type='table' "
        + "AND name IN ('papier', 'reihe', 'kurs')") === 3;
      if (!papier) throw new Error("Das ist keine Datenbank der Kurs-App.");
      if (version > SCHEMA) throw new Error("Die Datenbank ist neuer als diese Seite. "
        + "Bitte zuerst die Seite bei GitHub erneuern.");
      if (version < SCHEMA) throw new Error("Die Datenbank ist zu alt. Bitte die Kurs-App am Mac "
        + "einmal öffnen und die Datei neu speichern.");
      db.wert("SELECT COUNT(*) FROM kurs");
      db.sql.run("PRAGMA query_only = ON");
    } catch (e) {
      db.schliesse();
      throw /[ÄÖÜäöüß]|Datenbank/.test(e.message) ? e
        : new Error("Die Datenbank ist beschädigt oder unvollständig. Bitte neu speichern.");
    }
    return db;
  }

  schliesse() { this.sql.close(); }

  /** Wann der Mac zuletzt Kurse geladen hat (Date), null ohne Angabe. In der Datei steht UTC. */
  stand() {
    const text = this.wert("SELECT MAX(geladen_am) FROM reihe");
    return text ? new Date(text.replace(" ", "T") + "Z") : null;
  }

  /** Zeilen als Objekte */
  zeilen(befehl, werte = []) {
    const abfrage = this.sql.prepare(befehl), liste = [];
    try {
      abfrage.bind(werte);
      while (abfrage.step()) liste.push(abfrage.getAsObject());
    } finally {
      abfrage.free();
    }
    return liste;
  }

  wert(befehl, werte = []) {
    const [zeile] = this.zeilen(befehl, werte);
    return zeile ? Object.values(zeile)[0] : null;
  }

  /** Je Papier seine Reihen, die bevorzugte zuerst: Map(papier_id -> [reihe]) */
  papiere() {
    const papiere = new Map();
    for (const r of this.zeilen(
      `SELECT r.*, p.name, p.art, p.isin, p.wkn FROM papier p JOIN reihe r ON r.papier_id = p.id
       ORDER BY p.id, r.bevorzugt DESC, r.quelle, r.symbol`)) {
      const [neu, alt] = this.zeilen(
        "SELECT datum, close FROM kurs WHERE reihe_id=? ORDER BY datum DESC LIMIT 2", [r.id]);
      r.stand = neu ? tagAus(neu.datum) : null;
      r.kurs = neu ? neu.close : null;
      r.kurs_davor = alt ? alt.close : null;
      if (!papiere.has(r.papier_id)) papiere.set(r.papier_id, []);
      papiere.get(r.papier_id).push(r);
    }
    return papiere;
  }

  /** {tage, schluss, bereinigt} */
  kurse(reiheId) {
    const k = { tage: [], schluss: [], bereinigt: [] };
    const abfrage = this.sql.prepare(
      "SELECT datum, close, adj_close FROM kurs WHERE reihe_id=? ORDER BY datum");
    try {
      abfrage.bind([reiheId]);
      while (abfrage.step()) {
        const [tag, schluss, bereinigt] = abfrage.get();
        k.tage.push(tagAus(tag)); k.schluss.push(schluss); k.bereinigt.push(bereinigt);
      }
    } finally {
      abfrage.free();
    }
    return k;
  }

  /** [{id, name, papiere: Set}] nach Name */
  watchlists() {
    const listen = this.zeilen("SELECT id, name FROM watchlist ORDER BY name COLLATE NOCASE")
      .map(w => ({ ...w, papiere: new Set() }));
    for (const z of this.zeilen("SELECT watchlist_id, papier_id FROM watchlist_papier"))
      listen.find(w => w.id === z.watchlist_id)?.papiere.add(z.papier_id);
    return listen;
  }

  /** [{id, name, umschichtung, gewichte: Map(papier_id -> Anteil)}] nach Name */
  portfolios() {
    const liste = this.zeilen("SELECT id, name, umschichtung FROM portfolio ORDER BY name COLLATE NOCASE")
      .map(p => ({ ...p, gewichte: new Map() }));
    for (const z of this.zeilen(
      "SELECT portfolio_id, papier_id, gewicht FROM portfolio_papier ORDER BY rowid"))
      liste.find(p => p.id === z.portfolio_id)?.gewichte.set(z.papier_id, z.gewicht);
    return liste;
  }

  /** Wie kurse(), dazu hoch und tief; fehlende Werte als NaN */
  kurseMitSpanne(reiheId) {
    const k = { ...this.kurse(reiheId), hoch: [], tief: [] };
    for (const z of this.zeilen("SELECT high, low FROM kurs WHERE reihe_id=? ORDER BY datum", [reiheId])) {
      k.hoch.push(z.high ?? NaN);
      k.tief.push(z.low ?? NaN);
    }
    return k;
  }

  /** Abgehakte Auffaelligkeiten: Map("datum|art" -> notiz) */
  vermerke(reiheId) {
    return new Map(this.zeilen("SELECT datum, art, notiz FROM pruefvermerk WHERE reihe_id=?", [reiheId])
      .map(z => [`${z.datum}|${z.art}`, z.notiz]));
  }

  /** Quellen der Geschaeftszahlen eines Papiers: sec, csv */
  fundamentalquellen(papierId) {
    return this.zeilen("SELECT quelle FROM fundamentalquelle WHERE papier_id=? ORDER BY quelle DESC",
      [papierId]).map(z => z.quelle);
  }

  fundamentalwerte(papierId, quelle) {
    return this.zeilen(
      `SELECT merkmal, beginn, ende, einheit, bekannt_am, wert, formular
       FROM fundamentalwert WHERE papier_id=? AND quelle=? ORDER BY bekannt_am`, [papierId, quelle])
      .map(({ bekannt_am: bekannt, ...z }) => ({ ...z, beginn: z.beginn ? tagAus(z.beginn) : null,
        ende: tagAus(z.ende), bekannt: tagAus(bekannt) }));
  }

  /** [{tag, faktor}] aus der ersten Reihe des Papiers, die welche kennt */
  splits(papierId) {
    const alle = this.zeilen(
      `SELECT r.id, a.datum, a.wert FROM ausschuettung_split a JOIN reihe r ON r.id = a.reihe_id
       WHERE r.papier_id=? AND a.typ='split' ORDER BY r.bevorzugt DESC, r.id, a.datum`, [papierId]);
    return alle.filter(z => z.id === alle[0].id).map(z => ({ tag: tagAus(z.datum), faktor: z.wert }));
  }

  /** [{quelle, code, name, geladen_am, werte: Map(periode -> Map(bekannt_am -> wert))}];
      bekannt_am ist leer, wenn unbekannt */
  wirtschaft() {
    return this.zeilen("SELECT id, quelle, code, name, geladen_am FROM wirtschaftsreihe").map(r => {
      const werte = new Map();
      for (const z of this.zeilen(
        "SELECT periode, bekannt_am, wert FROM wirtschaftswert WHERE reihe_id=? ORDER BY periode, bekannt_am",
        [r.id])) {
        if (!werte.has(z.periode)) werte.set(z.periode, new Map());
        werte.get(z.periode).set(z.bekannt_am, z.wert);
      }
      return { ...r, werte };
    });
  }

  /** Ereignisse des Papiers und des ganzen Marktes, neueste zuerst */
  ereignisse(papierId) {
    return this.zeilen(
      `SELECT * FROM ereignis WHERE papier_id IS NULL OR papier_id=?
       ORDER BY datum DESC, id DESC`, [papierId]);
  }

  /** Alle Ereignisse samt Namen des Papiers (null: ganzer Markt), neueste zuerst */
  alleEreignisse() {
    return this.zeilen(`SELECT e.*, p.name AS papier FROM ereignis e LEFT JOIN papier p ON p.id=e.papier_id
      ORDER BY e.datum DESC, e.id DESC`);
  }

  /** Zugeordnete Wikipedia-Artikel: [{id, sprache, artikel}] */
  aufmerksamkeitsreihen(papierId) {
    return this.zeilen(
      "SELECT id, sprache, artikel FROM aufmerksamkeitsreihe WHERE papier_id=? ORDER BY sprache", [papierId]);
  }

  /** Hilfe aus der Kopie fuers iPhone: {seiten: [{id, bereich, bereichstitel, titel, text}],
      bilder: [{name, breite, hoehe, daten}]}; null, wenn die Datei noch keine enthaelt */
  hilfe() {
    if (!this.wert("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='hilfeseite'")) return null;
    return { seiten: this.zeilen("SELECT id, bereich, bereichstitel, titel, text FROM hilfeseite ORDER BY nr"),
      bilder: this.zeilen("SELECT name, breite, hoehe, daten FROM hilfebild") };
  }

  /** Kurse des Boersenspiels in EUR, siehe spielregeln.js; leer, wenn am Mac das Spielpaket fehlt */
  spielpapiere() {
    if (!this.wert("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='spielpapier'")) return new Map();
    return new Map(this.zeilen("SELECT * FROM spielpapier").map(z => [z.symbol, { ...z,
      tage: new Int32Array(z.tage.slice().buffer), werte: new Float64Array(z.werte.slice().buffer) }]));
  }

  /** Map: Uebung -> {aufgabe, ziel}; leer bei aelteren Dateien */
  uebungstexte() {
    if (!this.wert("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='uebungstext'")) return new Map();
    return new Map(this.zeilen("SELECT id, aufgabe, ziel FROM uebungstext").map(z => [z.id, z]));
  }

  /** Depots vom Mac, fertig gerechnet, neueste zuerst; Aufbau siehe kurse/depotkopie.py */
  depots() {
    if (!this.wert("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='depotansicht'")) return [];
    return this.zeilen("SELECT daten FROM depotansicht ORDER BY nr").map(z => JSON.parse(z.daten));
  }

  /** Abrufe je Tag: {tage, werte} */
  aufmerksamkeitswerte(reiheId) {
    const liste = this.zeilen(
      "SELECT datum, wert FROM aufmerksamkeitswert WHERE reihe_id=? ORDER BY datum", [reiheId]);
    return { tage: liste.map(z => tagAus(z.datum)), werte: liste.map(z => z.wert) };
  }
}
