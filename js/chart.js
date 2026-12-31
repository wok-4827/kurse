// Zeitreihen auf einer Zeichenflaeche: Achsen, Verdichtung, Ablesen mit dem Finger.
import { alsDatum, naechsteStelle, stelleAb } from "./rechnen.js";
import { zahl } from "./zahlen.js";

const LINKS = 8, OBEN = 10, UNTEN = 24;
const MONATE = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];

function schritt(spanne, anzahl) {
  const roh = spanne / anzahl, zehner = 10 ** Math.floor(Math.log10(roh));
  return [1, 2, 5, 10].find(f => f * zehner >= roh) * zehner;
}

/** Beschriftungen der Werteachse: [[wert, text]] */
export function wertmarken(von, bis, log, anzahl = 5) {
  const nachkomma = s => Math.max(0, Math.ceil(-Math.log10(s) - 1e-9));
  if (log && bis / von > 20) {           // 1, 2, 5, 10 ...; bei grosser Spanne nur Zehner
    const faktoren = bis / von > 1000 ? [1] : [1, 2, 5], marken = [];
    for (let e = Math.floor(Math.log10(von)); e <= Math.ceil(Math.log10(bis)); e++)
      for (const f of faktoren) {
        const w = f * 10 ** e;
        if (w >= von && w <= bis) marken.push([w, zahl(w, nachkomma(w))]);
      }
    return marken;
  }
  const s = schritt(bis - von, anzahl), marken = [];
  for (let k = Math.ceil(von / s - 1e-9); k * s <= bis + s * 1e-9; k++)
    marken.push([k * s, zahl(k * s, nachkomma(s))]);
  return marken;
}

/** Beschriftungen der Zeitachse: [[tag, text]] */
export function zeitmarken(von, bis, anzahl = 5) {
  const marken = [], a = alsDatum(von), jahre = (bis - von) / 365.25;
  if (jahre > anzahl * 0.6) {
    const s = Math.max(1, schritt(jahre, anzahl));
    for (let j = Math.ceil(a.getUTCFullYear() / s) * s; ; j += s) {
      const tag = Date.UTC(j, 0, 1) / 86400000;
      if (tag > bis) return marken;
      if (tag >= von) marken.push([tag, String(j)]);
    }
  }
  const monate = jahre * 12;
  if (monate > 2.5) {
    const s = [1, 2, 3, 6].find(n => monate / n <= anzahl) ?? 12;
    for (let m = a.getUTCFullYear() * 12 + Math.ceil(a.getUTCMonth() / s) * s; ; m += s) {
      const tag = Date.UTC(Math.floor(m / 12), m % 12, 1) / 86400000;
      if (tag > bis) return marken;
      if (tag >= von) marken.push([tag,
        `${MONATE[m % 12]} ${String(Math.floor(m / 12)).slice(2)}`]);
    }
  }
  const s = Math.max(1, Math.ceil((bis - von) / anzahl));
  for (let tag = von; tag <= bis; tag += s) {
    const d = alsDatum(tag);
    marken.push([tag, `${d.getUTCDate()}.${d.getUTCMonth() + 1}.`]);
  }
  return marken;
}

// [Abstand der Striche in Tagen, Einheit in Tagen, Name], wie Tagesachse in kurse/charts.py
const STUFEN = [[1, 1, "T."], [7, 7, "Wo."], [30.4375, 30.4375, "Mon."], [91.3125, 30.4375, "Mon."],
  [182.625, 30.4375, "Mon."], [365.25, 365.25, "J."], [730.5, 365.25, "J."], [1826.25, 365.25, "J."],
  [3652.5, 365.25, "J."]];

/** Zeitachse ohne Jahreszahlen: Abstand zum Tag beginn, fuer verdeckte Runden */
export function abstandsmarken(von, bis, beginn, anzahl = 4) {
  const [abstand, einheit, name] = STUFEN.find(s => (bis - von) / s[0] <= anzahl) ?? STUFEN.at(-1);
  const marken = [];
  for (let i = Math.ceil((von - beginn) / abstand); beginn + i * abstand <= bis; i++) {
    const n = Math.round(i * abstand / einheit);
    marken.push([beginn + i * abstand, n ? `${n > 0 ? "+" : ""}${n} ${name}` : "Beginn"]);
  }
  return marken;
}

matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  for (const f of document.querySelectorAll("canvas.chart")) f.chart.zeichne();
});

export class Chart {
  /** beimAblesen(stelle oder null): der Finger zeigt auf diesen Tag bzw. ist weg. */
  constructor(beschreibung, beimAblesen) {
    this.flaeche = document.createElement("canvas");
    this.flaeche.className = "chart";
    this.flaeche.chart = this;
    this.flaeche.setAttribute("role", "img");
    this.flaeche.setAttribute("aria-label", beschreibung);
    this.beimAblesen = beimAblesen;
    this.stelle = null;
    this.reihen = [];
    new ResizeObserver(() => this.zeichne()).observe(this.flaeche);
    const lies = e => {
      if (!this.tage?.length) return;
      const x = e.clientX - this.flaeche.getBoundingClientRect().left;
      const anteil = Math.min(1, Math.max(0, (x - LINKS) / this.breite));
      this.zeige(naechsteStelle(this.tage, this.von + anteil * (this.bis - this.von)));
    };
    this.flaeche.addEventListener("pointerdown", lies);
    this.flaeche.addEventListener("pointermove", e => {
      if (e.pointerType === "mouse" || e.buttons) lies(e);
    });
    for (const ende of ["pointerup", "pointercancel", "pointerleave"])
      this.flaeche.addEventListener(ende, () => this.zeige(null));
  }

  zeige(stelle) {
    if (stelle === this.stelle) return;
    this.stelle = stelle;
    this.beimAblesen(stelle);
    this.zeichne();
  }

  /** reihen: [{werte, farbe}] ueber dieselben Tage; farbe ist eine CSS-Variable.
      punkte: Stellen, an denen Ereignisse liegen; flaeche: bis zur Null fuellen;
      zeit und wert: feste Bereiche [von, bis] statt der passenden; achse: eigene Beschriftung
      [[tag, text]]; band: [von, bis] grau hinterlegt; trennung: senkrechte Linie an diesem Tag */
  setze(tage, reihen, { log = false, punkte = [], flaeche = false, zeit = null, wert = null,
    achse = null, band = null, trennung = null } = {}) {
    Object.assign(this, { tage, reihen, log, punkte, gefuellt: flaeche, zeit, wert, achse, band, trennung,
      stelle: null });
    this.beimAblesen(null);
    this.zeichne();
  }

  zeichne() {
    const f = this.flaeche, b = f.clientWidth, h = f.clientHeight;
    if (!b || !h) return;
    const dichte = window.devicePixelRatio || 1;
    f.width = Math.round(b * dichte);
    f.height = Math.round(h * dichte);
    const z = f.getContext("2d"), stil = getComputedStyle(f);
    const farbe = name => stil.getPropertyValue(name).trim();
    z.scale(dichte, dichte);
    z.font = `12px ${stil.fontFamily}`;
    if (!this.tage?.length) {
      z.fillStyle = farbe("--text-leise");
      z.textAlign = "center";
      z.fillText("Keine Werte", b / 2, h / 2);
      return;
    }
    // Bereich der Werte mit etwas Luft
    const skala = this.log ? Math.log10 : w => w, zurueck = this.log ? w => 10 ** w : w => w;
    let unten = Infinity, oben = -Infinity;
    for (const r of this.reihen) for (const w of r.werte) {
      if (!Number.isFinite(w)) continue;
      if (w < unten) unten = w;
      if (w > oben) oben = w;
    }
    unten = skala(unten); oben = skala(oben);
    if (this.gefuellt) oben = Math.max(oben, 0);
    if (this.wert) [unten, oben] = this.wert;
    const luft = (oben - unten) * 0.05 || Math.abs(oben) * 0.05 || 1;
    unten -= luft; oben += luft;

    const marken = wertmarken(zurueck(unten), zurueck(oben), this.log);
    const rand = Math.max(...marken.map(m => z.measureText(m[1]).width), 20) + 12;
    this.breite = b - LINKS - rand;
    const hoehe = h - OBEN - UNTEN;
    [this.von, this.bis] = this.zeit ?? [this.tage[0], this.tage[this.tage.length - 1]];
    this.bis = Math.max(this.bis, this.von + 1);
    const x = tag => LINKS + (tag - this.von) / (this.bis - this.von) * this.breite;
    const y = w => OBEN + (oben - skala(w)) / (oben - unten) * hoehe;

    if (this.band) {
      z.fillStyle = farbe("--flaeche");
      z.fillRect(x(this.band[0]), OBEN, x(this.band[1]) - x(this.band[0]), hoehe);
    }
    z.lineWidth = 1;
    if (this.trennung !== null) {
      const hier = Math.round(x(this.trennung)) + 0.5;
      z.strokeStyle = farbe("--text-leise");
      z.setLineDash([4, 3]);
      z.beginPath(); z.moveTo(hier, OBEN); z.lineTo(hier, OBEN + hoehe); z.stroke();
      z.setLineDash([]);
    }
    z.strokeStyle = farbe("--gitter");
    z.fillStyle = farbe("--text-leise");
    z.textAlign = "left";
    z.textBaseline = "middle";
    for (const [w, text] of marken) {
      const hier = Math.round(y(w)) + 0.5;
      z.beginPath(); z.moveTo(LINKS, hier); z.lineTo(LINKS + this.breite, hier); z.stroke();
      z.fillText(text, LINKS + this.breite + 8, hier);
    }
    z.textAlign = "center";
    for (const [tag, text] of this.achse ?? zeitmarken(this.von, this.bis)) {
      const halb = z.measureText(text).width / 2;
      const hier = Math.min(Math.max(x(tag), LINKS + halb), LINKS + this.breite - halb);
      z.fillText(text, hier, h - UNTEN / 2 + 2);
    }

    z.lineWidth = 2;
    z.lineJoin = "round";
    for (const r of this.reihen) {
      z.strokeStyle = farbe(r.farbe);
      this.linie(z, r.werte, x, y);
      if (this.gefuellt) {               // die Linie bis zur Null schliessen
        z.lineTo(x(this.tage[this.tage.length - 1]), y(0));
        z.lineTo(x(this.tage[0]), y(0));
        z.globalAlpha = 0.22;
        z.fillStyle = farbe(r.farbe);
        z.fill();
        z.globalAlpha = 1;
      }
    }
    for (const i of this.punkte) this.punkt(z, x(this.tage[i]), y(this.reihen[0].werte[i]),
      farbe("--ereignis"), farbe("--grund"));
    if (this.stelle !== null) {
      const hier = x(this.tage[this.stelle]);
      z.strokeStyle = farbe("--text-leise");
      z.lineWidth = 1;
      z.beginPath(); z.moveTo(hier, OBEN); z.lineTo(hier, OBEN + hoehe); z.stroke();
      for (const r of this.reihen)
        if (Number.isFinite(r.werte[this.stelle]))
          this.punkt(z, hier, y(r.werte[this.stelle]), farbe(r.farbe), farbe("--grund"));
    }
  }

  punkt(z, x, y, farbe, grund) {
    z.beginPath(); z.arc(x, y, 4.5, 0, 2 * Math.PI);
    z.fillStyle = farbe; z.fill();
    z.strokeStyle = grund; z.lineWidth = 2; z.stroke();
  }

  /** Bei mehr Tagen als Bildpunkten je Spalte Hoch und Tief, damit keine Spitze fehlt. */
  linie(z, werte, x, y) {
    const n = werte.length;
    z.beginPath();
    let offen = false;
    const hin = (px, w) => {
      if (offen) z.lineTo(px, y(w)); else z.moveTo(px, y(w));
      offen = true;
    };
    if (n <= this.breite * 2) {
      for (let i = 0; i < n; i++)
        if (Number.isFinite(werte[i])) hin(x(this.tage[i]), werte[i]); else offen = false;
    } else {
      for (let i = 0; i < n;) {
        const spalte = Math.floor(x(this.tage[i]));
        let tief = null, hoch = null, j = i;
        for (; j < n && Math.floor(x(this.tage[j])) === spalte; j++) {
          if (!Number.isFinite(werte[j])) continue;
          if (tief === null || werte[j] < werte[tief]) tief = j;
          if (hoch === null || werte[j] > werte[hoch]) hoch = j;
        }
        if (tief === null) offen = false;                  // ganze Spalte ohne Wert: Luecke
        else for (const k of [Math.min(tief, hoch), Math.max(tief, hoch)])
          hin(x(this.tage[k]), werte[k]);
        i = j;
      }
    }
    z.stroke();
  }
}

/** Verteilung der Tagesrenditen mit senkrechten Marken. h: Ergebnis von rechnen.histogramm;
    marken: [[text, wert in Prozent]]; beimAblesen(balken oder null) */
export class Balken {
  constructor(beschreibung, h, marken, beimAblesen) {
    Object.assign(this, { h, marken, beimAblesen, stelle: null });
    this.flaeche = document.createElement("canvas");
    this.flaeche.className = "chart balken";
    this.flaeche.chart = this;
    this.flaeche.setAttribute("role", "img");
    this.flaeche.setAttribute("aria-label", beschreibung);
    new ResizeObserver(() => this.zeichne()).observe(this.flaeche);
    const lies = e => {
      const f = this.flaeche.getBoundingClientRect(), n = h.anzahl.length;
      const i = Math.floor((e.clientX - f.left - LINKS) / (f.width - 2 * LINKS) * n);
      this.zeige(Math.min(n - 1, Math.max(0, i)));
    };
    this.flaeche.addEventListener("pointerdown", lies);
    this.flaeche.addEventListener("pointermove", e => {
      if (e.pointerType === "mouse" || e.buttons) lies(e);
    });
    for (const ende of ["pointerup", "pointercancel", "pointerleave"])
      this.flaeche.addEventListener(ende, () => this.zeige(null));
    beimAblesen(null);
  }

  zeige(stelle) {
    if (stelle === this.stelle) return;
    this.stelle = stelle;
    this.beimAblesen(stelle);
    this.zeichne();
  }

  zeichne() {
    const f = this.flaeche, b = f.clientWidth, h = f.clientHeight;
    if (!b || !h) return;
    const dichte = window.devicePixelRatio || 1;
    f.width = Math.round(b * dichte);
    f.height = Math.round(h * dichte);
    const z = f.getContext("2d"), stil = getComputedStyle(f);
    const farbe = name => stil.getPropertyValue(name).trim();
    z.scale(dichte, dichte);
    z.font = `12px ${stil.fontFamily}`;
    z.textBaseline = "middle";
    const { kanten, anzahl } = this.h, von = kanten[0], bis = kanten[kanten.length - 1];
    const x = w => LINKS + (w - von) / (bis - von) * (b - 2 * LINKS);
    const boden = h - UNTEN, oben = OBEN + 18 * this.marken.length;
    const hoch = Math.max(...anzahl, 1);
    anzahl.forEach((n, i) => {
      const links = x(kanten[i]) + 0.5, breite = Math.max(x(kanten[i + 1]) - x(kanten[i]) - 1, 1);
      const hoehe = n / hoch * (boden - oben);
      z.globalAlpha = this.stelle === null || this.stelle === i ? 1 : 0.45;
      z.fillStyle = farbe("--f1");
      z.fillRect(links, boden - hoehe, breite, hoehe);
    });
    z.globalAlpha = 1;
    z.strokeStyle = farbe("--gitter");
    z.beginPath(); z.moveTo(LINKS, boden + 0.5); z.lineTo(b - LINKS, boden + 0.5); z.stroke();
    z.fillStyle = farbe("--text-leise");
    z.textAlign = "center";
    for (const [w, text] of wertmarken(von, bis, false, 6)) {
      const halb = z.measureText(text).width / 2;
      z.fillText(text, Math.min(Math.max(x(w), halb), b - halb), h - UNTEN / 2 + 2);
    }
    z.textAlign = "left";
    this.marken.forEach(([text, w], i) => {
      const hier = Math.round(x(w)) + 0.5, zeile = OBEN + 18 * i;
      z.strokeStyle = z.fillStyle = farbe("--text");
      z.setLineDash([4, 3]);
      z.beginPath(); z.moveTo(hier, zeile); z.lineTo(hier, boden); z.stroke();
      z.setLineDash([]);
      const breite = z.measureText(text).width;
      const links = hier + breite + 7 > b ? hier - breite - 7 : hier + 3;      // am Rand auf die andere Seite
      z.fillStyle = farbe("--grund");
      z.fillRect(links, zeile - 8, breite + 4, 16);
      z.fillStyle = farbe("--text");
      z.fillText(text, links + 2, zeile);
    });
  }
}

/** Ereignisse auf Handelstage legen: Map(stelle -> [titel]). An einem handelsfreien Tag gehoert
    das Ereignis zum naechsten Handelstag. ereignisse: [{tag, titel}] */
export function ereignisstellen(tage, ereignisse) {
  const stellen = new Map();
  for (const e of [...ereignisse].sort((a, b) => a.tag - b.tag)) {
    const i = stelleAb(tage, e.tag);
    if (!tage.length || i >= tage.length || e.tag < tage[0]) continue;
    if (!stellen.has(i)) stellen.set(i, []);
    stellen.get(i).push(e.titel);
  }
  return stellen;
}
