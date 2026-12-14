// Bauseite für das Anstiege-Verzeichnis (anstiege-bauen.html).
// Liest data/anstiege-liste.json + data/quaeldich-paesse.geojson, berechnet fehlende Pässe
// (js/logic/alpineBuild.js) und bietet die fertige Datei data/anstiege.json zum Download an.
// Zwischenstand liegt in einer eigenen IndexedDB im Browser (kein Einfluss auf Routen/Ordner).

import { loadConfig } from '../loadConfig.js';
import { buildPassClimbs } from '../logic/alpineBuild.js';
import { ALPINE_BUILD } from '../settings.js';

const $ = (id) => document.getElementById(id);
const { config, hasKey } = await loadConfig();

// ---- Entwurf im Browser (IndexedDB) ----
function openDraftDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('col-anstiege-bau', 1);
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

// ---- Daten laden ----
async function fetchJson(url) {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) return null;
  return response.json();
}

const list = await fetchJson('data/anstiege-liste.json');
const geo = await fetchJson('data/quaeldich-paesse.geojson');
if (!list || !geo) {
  $('b-status').textContent = 'data/anstiege-liste.json oder data/quaeldich-paesse.geojson fehlt.';
  throw new Error('Dateien fehlen');
}
const passBySlug = new Map();
for (const f of geo.features) {
  if (f.geometry?.type !== 'Point' || !f.properties?.TextID) continue;
  passBySlug.set(f.properties.TextID, {
    slug: f.properties.TextID,
    name: f.properties.name,
    lat: f.geometry.coordinates[1],
    lon: f.geometry.coordinates[0],
    sourceEle: typeof f.properties.ele === 'number' ? f.properties.ele : null,
  });
}

let data = (await draftGet()) || (await fetchJson('data/anstiege.json')) || emptyData();
function emptyData() {
  return { format: 'col-anstiege', version: 1, builtAt: null, passes: {}, climbs: [] };
}

// ---- Anzeige ----
let running = false;
let stopRequested = false;
const log = (text) => {
  const box = $('b-log');
  box.textContent += `${text}\n`;
  box.scrollTop = box.scrollHeight;
};

function render() {
  const rows = $('b-rows');
  rows.innerHTML = '';
  for (const slug of list.paesse) {
    const pass = passBySlug.get(slug);
    const entry = data.passes[slug];
    const count = data.climbs.filter((c) => c.slug === slug).length;
    const tr = document.createElement('tr');
    let status = '<span class="st-open">offen</span>';
    if (!pass) status = '<span class="st-none">nicht in der quäldich-Datei</span>';
    else if (entry?.status === 'ok') status = '<span class="st-ok">fertig</span>';
    else if (entry?.status === 'none') status = '<span class="st-none">keine Auffahrt gefunden</span>';
    tr.innerHTML = `<td>${pass?.name || slug}</td><td>${status}</td><td class="num">${count}</td><td>${(entry?.notes || []).slice(0, 3).join(' · ')}</td>`;
    rows.appendChild(tr);
  }
  const open = list.paesse.filter((s) => passBySlug.has(s) && !data.passes[s]).length;
  $('b-run').disabled = running || !hasKey || open === 0;
  $('b-stop').disabled = !running;
  $('b-download').disabled = data.climbs.length === 0;
  if (!running) {
    $('b-status').textContent = `${list.paesse.length} Pässe in der Liste · ${Object.keys(data.passes).length} berechnet · ${data.climbs.length} Auffahrten · ${open} offen.`
      + (hasKey ? '' : ' API-Schlüssel fehlt (js/config.js).');
  }
}

async function run() {
  running = true;
  stopRequested = false;
  render();
  const todo = list.paesse.filter((s) => passBySlug.has(s) && !data.passes[s]);
  try {
    for (let i = 0; i < todo.length && !stopRequested; i++) {
      const pass = { ...passBySlug.get(todo[i]), starts: list.auffahrten?.[todo[i]] || null };
      $('b-status').textContent = `Pass ${i + 1} von ${todo.length}: ${pass.name} …`;
      log(`▶ ${pass.name} (${pass.sourceEle ?? '?'} m laut quäldich-Datei)`);
      const result = await buildPassClimbs(config, pass, (text) => { $('b-status').textContent = text; });
      data.climbs = data.climbs.filter((c) => c.slug !== pass.slug).concat(result.climbs);
      data.passes[pass.slug] = {
        name: pass.name,
        status: result.climbs.length > 0 ? 'ok' : 'none',
        builtAt: new Date().toISOString().slice(0, 10),
        notes: result.notes,
      };
      for (const c of result.climbs) {
        log(`  ✔ ${c.approach || '?'} (${c.countryName || '?'}): ${(c.lengthM / 1000).toFixed(1)} km, ${c.gainM} Hm, Ø ${c.avgGradient} %, max. ${c.maxGradient} %`);
      }
      for (const note of result.notes) log(`  · ${note}`);
      data.builtAt = new Date().toISOString().slice(0, 10);
      await draftPut(data);
      render();
    }
  } catch (error) {
    log(`✖ Abbruch: ${error.message}`);
    $('b-status').textContent = `Abbruch: ${error.message}`;
  } finally {
    running = false;
    render();
  }
}

function download() {
  const out = {
    format: 'col-anstiege',
    version: 1,
    builtAt: data.builtAt,
    source: {
      passes: 'quäldich-Pässelexikon (Name, Koordinaten, Höhe), © quaeldich.de, ODbL 1.0',
      routesAndElevation: 'OpenRouteService (HeiGIT), Profil cycling-road, Höhen über 200 m geglättet',
      places: 'Pelias-Ortssuche (HeiGIT) am Fuß der Auffahrt',
      method: `Radrouten von ${ALPINE_BUILD.bearings.length} Richtungen (${ALPINE_BUILD.startDistanceKm} km Luftlinie) zur Passhöhe; Anstieg = Fuß bis Passhöhe; Steigung max. = steilster 500-m-Abschnitt`,
    },
    passes: data.passes,
    climbs: [...data.climbs].sort((a, b) => a.name.localeCompare(b.name, 'de') || b.lengthM - a.lengthM),
  };
  const blob = new Blob([JSON.stringify(out)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'anstiege.json';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

$('b-run').addEventListener('click', run);
$('b-stop').addEventListener('click', () => { stopRequested = true; $('b-status').textContent = 'Wird nach dem aktuellen Pass angehalten …'; });
$('b-download').addEventListener('click', download);
$('b-reset').addEventListener('click', async () => {
  if (running || !confirm('Entwurf im Browser verwerfen und von der Datei data/anstiege.json neu beginnen?')) return;
  await draftPut(null);
  data = (await fetchJson('data/anstiege.json')) || emptyData();
  render();
});

// Zum Testen aus der Konsole: window.__bauen
window.__bauen = { get data() { return data; }, run, download };
render();
