// Bauseite für data/auffahrten.json (auffahrten-bauen.html).
//
// Für jeden Pass mit festen Startorten (eigene Liste, Verzeichnis-Liste, Wikipedia-Datei – dieselben Regeln wie
// beim Planen) misst sie einmal alle Auffahrten mit knownStartSides aus climbSides.js, also mit GENAU dem
// Verfahren der Planung. Die Planung nimmt diese Pässe dann aus der Datei statt live zu rechnen.
//
// Über mehrere Tage fortsetzbar (OpenRouteService: ca. 2.000 Routing-Anfragen am Tag): Der Stand liegt in einer
// eigenen IndexedDB im Browser (kein Einfluss auf Routen/Ordner), fertige Pässe werden übersprungen, bei
// Fehler 429 hält die Seite sauber an.

import { loadConfig } from '../loadConfig.js';
import { BIKE_TYPES } from '../settings.js';
import { orsUsage } from '../api/ors.js';
import { geocodeUsage } from '../api/geocode.js';
import { loadStartLists, knownStartsOf, startsFingerprint, knownStartSides } from '../logic/climbSides.js';

const $ = (id) => document.getElementById(id);
const { config, hasKey } = await loadConfig();
const FORMAT = 'col-auffahrten';

// ---- Entwurf im Browser (IndexedDB) ----
function openDraftDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('col-auffahrten-bau', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('draft');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function draftGet() {
  const db = await openDraftDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction('draft').objectStore('draft').get('data');
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}
async function draftPut(value) {
  const db = await openDraftDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('draft', 'readwrite');
    if (value) tx.objectStore('draft').put(value, 'data'); else tx.objectStore('draft').delete('data');
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

// ---- Anfragen heute (im Browser gezählt; das echte Kontingent kennt nur OpenRouteService) ----
const today = () => new Date().toISOString().slice(0, 10);
function usageToday() {
  try {
    const u = JSON.parse(localStorage.getItem('col-auffahrten-bau-tag') || 'null');
    if (u?.date === today()) return u;
  } catch { /* kaputter Eintrag → neu beginnen */ }
  return { date: today(), ors: 0, geocode: 0 };
}
function addUsage(ors, geocode) {
  const u = usageToday();
  u.ors += ors;
  u.geocode += geocode;
  localStorage.setItem('col-auffahrten-bau-tag', JSON.stringify(u));
}

// ---- Daten laden ----
async function fetchJson(url) {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) return null;
  return response.json();
}

const geo = await fetchJson('data/quaeldich-paesse.geojson');
const lists = await loadStartLists();
if (!geo) {
  $('a-status').textContent = 'data/quaeldich-paesse.geojson fehlt.';
  throw new Error('Datei fehlt');
}
const passBySlug = new Map();
for (const f of geo.features) {
  if (f.geometry?.type !== 'Point' || !f.properties?.TextID) continue;
  passBySlug.set(f.properties.TextID, {
    slug: f.properties.TextID,
    name: f.properties.name,
    lat: f.geometry.coordinates[1],
    lon: f.geometry.coordinates[0],
  });
}

// Warteschlange: alle Pässe mit festen Startorten, die in der quäldich-Datei stehen.
// Reihenfolge: eigene Liste, dann Verzeichnis-Liste, dann Wikipedia-Datei.
const queue = [];
const seen = new Set();
for (const qid of [...Object.keys(lists.points), ...Object.keys(lists.towns), ...Object.keys(lists.wiki)]) {
  if (seen.has(qid)) continue;
  seen.add(qid);
  const starts = knownStartsOf(lists, qid);
  const pass = passBySlug.get(qid);
  if (!starts || !pass) continue;
  queue.push({
    ...pass,
    starts,
    fingerprint: startsFingerprint(lists, qid),
    // geschätzte Anfragen: je Startpunkt 1 Route, je Talort 1 Ortssuche + 1 Route
    orsNeeded: starts.points.length + starts.towns.length,
    geocodeNeeded: starts.towns.length,
  });
}
const missingInGeo = [...seen].filter((q) => q !== '_hinweis' && knownStartsOf(lists, q) && !passBySlug.has(q)).length;

let data = (await draftGet()) || validData(await fetchJson('data/auffahrten.json')) || emptyData();
function emptyData() {
  return { format: FORMAT, version: 1, builtAt: null, passes: {} };
}
function validData(d) {
  return d?.format === FORMAT && d.passes ? d : null;
}

// Ist ein Pass für diesen Radtyp fertig (und sind seine Startorte noch dieselben)?
const isDone = (item, bikeType) => {
  const entry = data.passes[item.slug];
  return Boolean(entry?.[bikeType] && entry.starts === item.fingerprint);
};

// ---- Anzeige ----
let running = false;
let stopRequested = false;
const bikeType = () => $('a-bike').value;
const onlyList = () => $('a-only').value.split(',').map((s) => s.trim()).filter(Boolean);
const log = (text) => {
  const box = $('a-log');
  box.textContent += `${text}\n`;
  box.scrollTop = box.scrollHeight;
};
const fmt = (n) => n.toLocaleString('de-DE');

function todoList() {
  const only = onlyList();
  return queue.filter((item) => !isDone(item, bikeType()) && (!only.length || only.includes(item.slug)));
}

function render() {
  const bt = bikeType();
  const open = queue.filter((item) => !isDone(item, bt));
  const done = queue.length - open.length;
  const startsTotal = queue.reduce((s, i) => s + i.orsNeeded, 0);
  const orsOpen = open.reduce((s, i) => s + i.orsNeeded, 0);
  const geoOpen = open.reduce((s, i) => s + i.geocodeNeeded, 0);
  const sidesTotal = queue.reduce((s, i) => s + (data.passes[i.slug]?.[bt]?.sides?.length || 0), 0);
  const u = usageToday();
  $('a-facts').innerHTML = `
    <span><b>${fmt(done)}</b> von ${fmt(queue.length)} Pässen fertig (${BIKE_TYPES[bt].label})</span>
    <span><b>${fmt(startsTotal)}</b> Startorte gesamt · <b>${fmt(sidesTotal)}</b> Auffahrten gespeichert</span>
    <span>offen: ca. <b>${fmt(orsOpen)}</b> Routing- + ${fmt(geoOpen)} Ortssuche-Anfragen (≈ ${Math.max(1, Math.ceil(orsOpen / 1900), Math.ceil(geoOpen / 950))} Tag(e))</span>
    <span>heute in diesem Browser: ${fmt(u.ors)} Routing, ${fmt(u.geocode)} Ortssuche</span>`;

  const rows = $('a-rows');
  rows.innerHTML = '';
  // nur offene + zuletzt gebaute zeigen wäre schöner; bei ~700 Pässen ist die ganze Tabelle aber noch schnell genug
  for (const item of queue) {
    const entry = data.passes[item.slug];
    const forBike = entry?.[bt];
    let status = '<span class="st-open">offen</span>';
    if (forBike && entry.starts !== item.fingerprint) status = '<span class="st-open">Startorte geändert → neu</span>';
    else if (forBike?.sides?.length) status = '<span class="st-ok">fertig</span>';
    else if (forBike) status = '<span class="st-none">keine Auffahrt</span>';
    const source = [item.starts.points.length ? 'eigene Liste' : '', item.starts.source === 'directory' ? 'Verzeichnis' : '',
      item.starts.source === 'wikipedia' ? 'Wikipedia' : ''].filter(Boolean).join(' + ');
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${escapeHtml(item.name || item.slug)}<br><small>${escapeHtml(item.slug)}</small></td><td>${source}</td>`
      + `<td class="num">${item.orsNeeded}</td><td>${status}</td><td class="num">${forBike ? forBike.sides.length : ''}</td>`
      + `<td>${escapeHtml((forBike?.notes || []).slice(0, 3).join(' · '))}</td>`;
    rows.appendChild(tr);
  }
  const todo = todoList();
  $('a-run').disabled = running || !hasKey || todo.length === 0;
  $('a-stop').disabled = !running;
  $('a-download').disabled = running || Object.keys(data.passes).length === 0;
  $('a-reset').disabled = running;
  $('a-import').disabled = running;
  $('a-bike').disabled = running;
  if (!running) {
    $('a-status').textContent = `${fmt(todo.length)} Pässe zu rechnen${onlyList().length ? ' (Auswahl)' : ''}.`
      + (missingInGeo ? ` ${missingInGeo} Pässe mit Startorten fehlen in der quäldich-Datei (übersprungen).` : '')
      + (hasKey ? '' : ' API-Schlüssel fehlt (js/config.js oder im Browser gespeichert).');
  }
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// Felder, die die Planung aus dem Anstieg selbst nimmt, nicht speichern (Datei kleiner)
function compactSide(side) {
  const { id, osmId, name, ...rest } = side;
  // Gipfelpunkt auf 5 Nachkommastellen (≈ 1 m) wie die Linie
  if (typeof rest.lat === 'number') rest.lat = Math.round(rest.lat * 1e5) / 1e5;
  if (typeof rest.lon === 'number') rest.lon = Math.round(rest.lon * 1e5) / 1e5;
  return rest;
}

async function run() {
  running = true;
  stopRequested = false;
  const bt = bikeType();
  const bike = BIKE_TYPES[bt];
  render();
  const todo = todoList();
  let orsBefore = orsUsage.requests;
  let geoBefore = geocodeUsage.requests;
  const flushUsage = () => {
    addUsage(orsUsage.requests - orsBefore, geocodeUsage.requests - geoBefore);
    orsBefore = orsUsage.requests;
    geoBefore = geocodeUsage.requests;
  };
  try {
    for (let i = 0; i < todo.length && !stopRequested; i++) {
      const item = todo[i];
      const climb = { id: `qd-${item.slug}`, quaeldichId: item.slug, osmId: null, name: item.name, lat: item.lat, lon: item.lon };
      $('a-status').textContent = `Pass ${i + 1} von ${todo.length}: ${item.name} …`;
      log(`▶ ${item.name} (${item.slug})`);
      const notes = [];
      const sides = await knownStartSides(config, climb, bike,
        (text) => { $('a-status').textContent = `Pass ${i + 1} von ${todo.length}: ${item.name} – ${text}`; },
        { strict: true, notes });
      flushUsage();
      const entry = data.passes[item.slug] && data.passes[item.slug].starts === item.fingerprint
        ? data.passes[item.slug]
        : { name: item.name, lat: item.lat, lon: item.lon, starts: item.fingerprint };
      entry[bt] = { builtAt: today(), sides: sides.map(compactSide), notes };
      data.passes[item.slug] = entry;
      data.builtAt = today();
      for (const s of sides) {
        log(`  ✔ ab ${s.footPlace}: ${(s.lengthM / 1000).toFixed(1)} km, ${s.gainM} Hm, Ø ${s.avgGradient} %, max. ${s.maxGradient} %`);
      }
      for (const n of notes) log(`  · ${n}`);
      await draftPut(data);
      render();
    }
    if (stopRequested) log('■ Angehalten.');
    else log('✔ Fertig – alle gewählten Pässe berechnet.');
  } catch (error) {
    flushUsage();
    if (error.status === 429) {
      log('■ Tageslimit erreicht – morgen weiter. (Der Pass, an dem es stoppte, wird dann neu gerechnet.)');
      $('a-status').textContent = 'Tageslimit erreicht – morgen weiter.';
    } else {
      log(`✖ Abbruch: ${error.message} (Der Pass wird beim nächsten Lauf neu gerechnet.)`);
      $('a-status').textContent = `Abbruch: ${error.message}`;
    }
  } finally {
    running = false;
    render();
    if ($('a-status').textContent.startsWith('Tageslimit') === false && stopRequested) $('a-status').textContent = 'Angehalten.';
  }
}

function download() {
  const out = {
    format: FORMAT,
    version: 1,
    builtAt: data.builtAt,
    source: {
      passes: 'quäldich-Pässelexikon (Name, Koordinaten), © quaeldich.de, ODbL 1.0',
      starts: 'data/auffahrten-startpunkte.json (eigene Punkte), data/anstiege-liste.json (Talorte), data/startorte-wikipedia.json (Wikipedia-Infoboxen, CC BY-SA 4.0)',
      routesAndElevation: 'OpenRouteService (HeiGIT), Profil je Radtyp, Höhen über 200 m geglättet',
      places: 'Pelias-Ortssuche (HeiGIT) für Talorte',
      method: 'wie die Planung (knownStartSides in js/logic/climbSides.js): ganze Auffahrt ab Startort bis Passhöhe, gleiche Straße zählt einmal',
    },
    hinweis: 'Gebaut mit auffahrten-bauen.html – nicht von Hand ändern. "starts" = Fingerabdruck der Startorte; passt er nicht mehr, rechnet die Planung diesen Pass live.',
    passes: data.passes,
  };
  const blob = new Blob([JSON.stringify(out)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'auffahrten.json';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

// Eingelesene Datei ergänzt den Entwurf: Pässe aus der Datei ersetzen gleichnamige im Entwurf
async function importFile(file) {
  let parsed;
  try {
    parsed = validData(JSON.parse(await file.text()));
  } catch { parsed = null; }
  if (!parsed) {
    alert('Das ist keine auffahrten.json (Format col-auffahrten).');
    return;
  }
  const count = Object.keys(parsed.passes).length;
  data.passes = { ...data.passes, ...parsed.passes };
  data.builtAt = parsed.builtAt || data.builtAt;
  await draftPut(data);
  log(`↻ ${count} Pässe aus „${file.name}“ eingelesen.`);
  render();
}

$('a-run').addEventListener('click', run);
$('a-stop').addEventListener('click', () => { stopRequested = true; $('a-status').textContent = 'Wird nach dem aktuellen Pass angehalten …'; });
$('a-download').addEventListener('click', download);
$('a-import').addEventListener('click', () => $('a-file').click());
$('a-file').addEventListener('change', (event) => {
  const file = event.target.files?.[0];
  if (file) importFile(file);
  event.target.value = '';
});
$('a-bike').addEventListener('change', render);
$('a-only').addEventListener('input', render);
$('a-reset').addEventListener('click', async () => {
  if (running || !confirm('Entwurf im Browser verwerfen und von der Datei data/auffahrten.json neu beginnen?')) return;
  await draftPut(null);
  data = validData(await fetchJson('data/auffahrten.json')) || emptyData();
  render();
});

// Zum Testen aus der Konsole: window.__auffahrten
window.__auffahrten = { get data() { return data; }, queue, run, download };
render();
