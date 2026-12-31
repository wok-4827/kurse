"use strict";
// Offline-Betrieb: haelt die Seite auf dem Geraet bereit. Die Datenbank speichert js/daten.js.
// Die naechsten beiden Zeilen setzt "python -m kurse webseite" im Projekt kursapp. Aendert sich
// VERSION, ersetzt das iPhone beim naechsten Oeffnen alle Dateien gemeinsam.
const VERSION = "3cee3d4c8e459047";
const DATEIEN = ["icon.png", "./", "js/app.js", "js/aufmerksamkeit.js", "js/backtest.js", "js/bausteine.js", "js/chart.js", "js/daten.js", "js/depot.js", "js/ereignisse.js", "js/fundamental.js", "js/geschaeftszahlen.js", "js/hilfe.js", "js/markdown.js", "js/modelle.js", "js/papier.js", "js/portfolio.js", "js/pruefen.js", "js/qualitaet.js", "js/rechnen.js", "js/regeln.js", "js/schaetzen.js", "js/spiel.js", "js/spielauswertung.js", "js/spielregeln.js", "js/spielstand.js", "js/spieluebungen.js", "js/studie.js", "js/vergleich.js", "js/wirtschaft.js", "js/zahlen.js", "sqljs/sql-wasm.js", "sqljs/sql-wasm.wasm", "style.css"];

const SPEICHER = "kursapp-" + VERSION;

self.addEventListener("install", ereignis => ereignis.waitUntil((async () => {
  const speicher = await caches.open(SPEICHER);
  await speicher.addAll(DATEIEN.map(d => new Request(d, { cache: "reload" })));
  await self.skipWaiting();
})()));

self.addEventListener("activate", ereignis => ereignis.waitUntil((async () => {
  // Nur eigene Speicher: andere Seiten desselben GitHub-Kontos teilen sich den Browserspeicher
  for (const name of await caches.keys())
    if (name.startsWith("kursapp-") && name !== SPEICHER) await caches.delete(name);
  await self.clients.claim();
})()));

self.addEventListener("fetch", ereignis => {
  const adresse = new URL(ereignis.request.url), bereich = new URL(self.registration.scope);
  if (ereignis.request.method !== "GET" || adresse.origin !== bereich.origin
      || !adresse.pathname.startsWith(bereich.pathname)) return;
  const name = adresse.pathname.slice(bereich.pathname.length) || "./";
  if (!DATEIEN.includes(name)) return;
  ereignis.respondWith((async () => {
    const speicher = await caches.open(SPEICHER);
    return await speicher.match(name, { ignoreSearch: true }) || fetch(ereignis.request);
  })());
});
