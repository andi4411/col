// Roadbook-Druckseite: baut aus einer gespeicherten Route oder einem ganzen Ordner
// ein Roadbook im A4-Format (Cover, Etappenübersicht, je Etappe Karte, Profil, Anstiege, Regionstext).
// Das PDF entsteht über den Druckdialog des Browsers („Als PDF speichern“).
//
// Aufruf: roadbook.html?route=<id>   oder   roadbook.html?folder=<id>

import * as storage from '../storage/storage.js';
import { planFromRecord } from '../logic/savedRoute.js';
import { renderElevationProfile } from '../ui/elevationProfile.js';
import { renderClimbCards } from '../ui/climbCards.js';
import { renderRegionText } from '../ui/regionTextView.js';
import { formatHours } from '../logic/ridingTime.js';
import { periodText, dayLabel, dateFmt } from '../logic/folderDays.js';
import { BIKE_TYPES, FOLDER_ROUTE_COLORS } from '../settings.js';
import { coverSvg, silhouetteFrom, COVER_STYLES } from './coverArt.js';

const $ = (id) => document.getElementById(id);
const nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const ROUTE_COLOR = '#2a5590';

const params = new URLSearchParams(location.search);
const docEl = $('rb-doc');

try {
  const book = await loadBook();
  document.title = `COL Roadbook – ${book.title}`;
  setupToolbar(book);
  await renderBook(book);
} catch (error) {
  docEl.innerHTML = '';
  const box = document.createElement('div');
  box.className = 'rb-error';
  box.textContent = `Das Roadbook konnte nicht erstellt werden: ${error.message}`;
  docEl.appendChild(box);
  setStatus('Fehler');
}

// ---------- Daten laden ----------
async function loadBook() {
  const routeId = params.get('route');
  const folderId = params.get('folder');
  if (routeId) {
    const route = await storage.getRoute(routeId);
    if (!route) throw new Error('Die Route wurde nicht gefunden (gelöscht?).');
    return { kind: 'route', title: route.name, folder: null, stages: [stageOf(route, null, 0)] };
  }
  if (folderId) {
    const folder = await storage.getFolder(folderId);
    if (!folder) throw new Error('Der Ordner wurde nicht gefunden (gelöscht?).');
    const stages = [];
    for (const item of folder.items) {
      const route = await storage.getRoute(item.routeId);
      if (route) stages.push(stageOf(route, item.day, stages.length));
    }
    if (stages.length === 0) throw new Error('In diesem Ordner liegen noch keine Routen.');
    return { kind: 'folder', title: folder.name, folder, stages };
  }
  throw new Error('Es wurde keine Route und kein Ordner angegeben.');
}

function stageOf(route, day, index) {
  return {
    route,
    plan: planFromRecord(route),
    day,
    number: index + 1,
    color: FOLDER_ROUTE_COLORS[index % FOLDER_ROUTE_COLORS.length],
  };
}

function totals(book) {
  let distanceM = 0; let ascentM = 0; let climbs = 0; let hours = 0;
  for (const s of book.stages) {
    distanceM += s.plan.distanceM;
    ascentM += s.plan.ascentM;
    climbs += s.plan.climbs.filter((c) => !c.missing).length;
    hours += s.plan.ridingTime.hours;
  }
  const days = new Set(book.stages.map((s) => s.day).filter(Boolean)).size;
  return { distanceM, ascentM, climbs, hours, days };
}

// ---------- Bedienleiste ----------
function setupToolbar(book) {
  const select = $('rb-style');
  for (const style of COVER_STYLES) select.append(new Option(style.label, style.id));
  select.addEventListener('change', () => renderCover(book));
  $('rb-reroll').addEventListener('click', () => renderCover(book));
  $('rb-print').addEventListener('click', () => window.print());
}

function setStatus(text) {
  $('rb-status').textContent = text;
}

// ---------- Aufbau ----------
async function renderBook(book) {
  docEl.innerHTML = '';
  const cover = sheet('cover');
  cover.id = 'rb-cover';
  docEl.appendChild(cover);
  renderCover(book);

  const waits = [];
  if (book.kind === 'folder') waits.push(renderOverview(book));
  for (const stage of book.stages) waits.push(...renderStage(book, stage));
  renderCredits();

  setStatus('Karten und Texte werden geladen …');
  await Promise.all([...waits, document.fonts?.ready].filter(Boolean));
  $('rb-print').disabled = false;
  setStatus('Fertig – jetzt „Als PDF speichern“ klicken.');
}

function sheet(extraClass = '') {
  const el = document.createElement('section');
  el.className = `sheet ${extraClass}`.trim();
  return el;
}

// ---------- Cover ----------
function renderCover(book) {
  const chosen = $('rb-style').value;
  const style = chosen === 'random'
    ? COVER_STYLES[Math.floor(Math.random() * COVER_STYLES.length)].id
    : chosen;
  const t = totals(book);
  const regions = [...new Set(book.stages.map((s) => (s.route.start?.name || '').split(',')[0].trim()).filter(Boolean))];
  const bikes = [...new Set(book.stages.map((s) => (BIKE_TYPES[s.route.bikeType] || BIKE_TYPES.road).label))];
  const period = book.folder ? periodText(book.folder) : '';
  const subtitle = [regions.slice(0, 3).join(' · '), period, bikes.join(' / ')].filter(Boolean).join('  —  ');
  const stats = [`${nf1.format(t.distanceM / 1000)} km`, `${nf0.format(t.ascentM)} Hm`, `${t.climbs} ${t.climbs === 1 ? 'Anstieg' : 'Anstiege'}`];
  if (book.kind === 'folder') stats.unshift(`${book.stages.length} Etappen`);

  $('rb-cover').innerHTML = coverSvg({
    style,
    seed: Math.random(),
    silhouette: silhouetteFrom(book.stages.map((s) => s.plan.coordinates)),
    title: book.title,
    kicker: book.kind === 'folder' ? 'Roadbook · Etappenbuch' : 'Roadbook',
    subtitle,
    stats,
    bigNumber: { value: nf0.format(t.distanceM / 1000), unit: 'KILOMETER' },
  });
  $('rb-cover').dataset.style = style;
}

// ---------- Etappenübersicht (Ordner) ----------
function renderOverview(book) {
  const page = sheet('overview');
  const t = totals(book);
  page.innerHTML = `<h2 class="rb-section-title">Die Etappen</h2>`;
  const table = document.createElement('table');
  table.className = 'stage-table';
  table.innerHTML = `<thead><tr><th>Etappe</th><th>Tag</th><th>Route</th><th class="num">Distanz</th><th class="num">Höhenmeter</th><th class="num">Anstiege</th><th class="num">Fahrzeit*</th></tr></thead>`;
  const body = document.createElement('tbody');
  for (const s of book.stages) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><span class="stage-dot" style="background:${s.color}"></span>${s.number}</td>
      <td>${s.day ? esc(dayLabel(book.folder, s.day)) : '–'}</td>
      <td>${esc(s.route.name)}</td>
      <td class="num">${nf1.format(s.plan.distanceM / 1000)} km</td>
      <td class="num">${nf0.format(s.plan.ascentM)} Hm</td>
      <td class="num">${s.plan.climbs.filter((c) => !c.missing).length}</td>
      <td class="num">${formatHours(s.plan.ridingTime.hours)}</td>`;
    body.appendChild(tr);
  }
  table.appendChild(body);
  const foot = document.createElement('tfoot');
  foot.innerHTML = `<tr><td colspan="3">Gesamt${t.days ? ` · ${t.days} Tage` : ''}</td>
    <td class="num">${nf1.format(t.distanceM / 1000)} km</td><td class="num">${nf0.format(t.ascentM)} Hm</td>
    <td class="num">${t.climbs}</td><td class="num">${formatHours(t.hours)}</td></tr>`;
  table.appendChild(foot);
  page.appendChild(table);

  const mapDiv = document.createElement('div');
  mapDiv.className = 'rb-map overview';
  page.appendChild(mapDiv);
  const note = document.createElement('p');
  note.className = 'hint';
  note.textContent = '* Fahrzeit: Schätzung der App ohne Pausen (Einstellungen in js/settings.js).';
  page.appendChild(note);
  docEl.appendChild(page);

  return drawMap(mapDiv, book.stages.map((s) => ({ coordinates: s.plan.coordinates, color: s.color })), []);
}

// ---------- Eine Etappe ----------
function renderStage(book, stage) {
  const { route } = stage;
  // Im Roadbook gibt es keine Suchliste: Anstiege je Etappe in Fahrtreihenfolge 1, 2, 3 … nummerieren
  let n = 0;
  const plan = { ...stage.plan, climbs: stage.plan.climbs.map((c) => (c.missing ? c : { ...c, number: ++n })) };
  const page = sheet('stage');
  const bike = BIKE_TYPES[route.bikeType] || BIKE_TYPES.road;
  const ridden = plan.climbs.filter((c) => !c.missing);
  const color = book.kind === 'folder' ? stage.color : ROUTE_COLOR;

  const head = document.createElement('header');
  head.className = 'stage-head';
  head.style.setProperty('--stage-color', color);
  const meta = [
    stage.day ? dayLabel(book.folder, stage.day) : null,
    `Start und Ziel: ${route.start?.name || '–'}`,
    bike.label,
  ].filter(Boolean).join(' · ');
  head.innerHTML = `<div class="stage-no">${book.kind === 'folder' ? 'Etappe' : 'Tour'}<b>${book.kind === 'folder' ? stage.number : '1'}</b></div>
    <h2>${esc(route.name)}</h2><div class="stage-meta">${esc(meta)}</div>`;
  page.appendChild(head);

  const kpis = document.createElement('div');
  kpis.className = 'kpis';
  kpis.append(
    kpi('Distanz', `${nf1.format(plan.distanceM / 1000)} km`, route.wishDistanceKm ? `Wunsch: ${route.wishDistanceKm} km` : ''),
    kpi('Höhenmeter', `${nf0.format(plan.ascentM)} Hm`, 'bergauf gesamt'),
    kpi('Anstiege', String(ridden.length), categorySummary(ridden)),
    kpi('Fahrzeit', formatHours(plan.ridingTime.hours), 'Schätzung ohne Pausen'),
  );
  page.appendChild(kpis);

  const mapDiv = document.createElement('div');
  mapDiv.className = 'rb-map';
  page.appendChild(mapDiv);

  const profile = document.createElement('div');
  profile.className = 'profile';
  page.appendChild(profile);
  renderElevationProfile(profile, plan.profile, plan.climbs, undefined, { startName: (route.start?.name || '').split(',')[0].trim() });

  const cards = document.createElement('div');
  cards.className = 'climb-cards';
  page.appendChild(cards);
  renderClimbCards(cards, plan.climbs, plan.profile);

  const region = document.createElement('section');
  region.className = 'region-text';
  page.appendChild(region);
  docEl.appendChild(page);

  const pins = ridden.map((c) => ({ lat: c.lat, lon: c.lon, label: c.number, color: c.category.color, textColor: c.category.textColor }));
  const mapReady = drawMap(mapDiv, [{ coordinates: plan.coordinates, color }], pins, route.start,
    ridden.some((c) => c.quaeldichId));
  const textReady = renderRegionText(region, route.start, plan).then(() => {
    // Fußnoten-Anker je Etappe eindeutig machen
    region.querySelectorAll('[id^="quelle-"]').forEach((el) => { el.id = `e${stage.number}-${el.id}`; });
    region.querySelectorAll('a[href^="#quelle-"]').forEach((a) => { a.setAttribute('href', `#e${stage.number}-${a.getAttribute('href').slice(1)}`); });
  });
  return [mapReady, textReady];
}

// ---------- Quellen ----------
function renderCredits() {
  const page = sheet('credits-sheet');
  page.innerHTML = `<section class="credits">
    <h3>Quellen und Hinweise</h3>
    <ul>
      <li>Routen und Höhendaten: OpenRouteService (HeiGIT), Kartendaten © OpenStreetMap-Mitwirkende (ODbL).</li>
      <li>Karten: © OpenStreetMap-Mitwirkende (openstreetmap.org/copyright).</li>
      <li>Pässe: quäldich-Pässelexikon, quaeldich.de (ODbL 1.0).</li>
      <li>Texte zu Orten und Pässen: Auszüge aus der deutschsprachigen Wikipedia (CC BY-SA 4.0), Quellen jeweils bei der Etappe.</li>
      <li>Anstiege, Kategorien, Höhenmeter und Fahrzeiten: von der App aus diesen Daten berechnet; Fahrzeiten sind Schätzungen ohne Pausen.</li>
      <li>Cover: von der App gezeichnet; die Berg-Silhouette ist das Höhenprofil der Route(n).</li>
    </ul>
    <p>Erstellt mit COL am ${dateFmt.format(new Date())}.</p>
  </section>`;
  docEl.appendChild(page);
}

// ---------- Karte ----------
// Wartet, bis die Kartenkacheln geladen sind (höchstens 12 s), damit sie im PDF erscheinen.
function drawMap(container, lines, pins, start, withQuaeldich) {
  return new Promise((resolve) => {
    const map = L.map(container, {
      zoomControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false,
      boxZoom: false, keyboard: false, touchZoom: false,
    });
    map.attributionControl.setPrefix(false);
    if (withQuaeldich) map.attributionControl.addAttribution('Pässe: quaeldich.de (ODbL)');
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap-Mitwirkende',
    });
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    tiles.on('load', finish);
    setTimeout(finish, 12000);

    const bounds = L.latLngBounds([]);
    for (const l of lines) {
      const latLngs = l.coordinates.map(([lon, lat]) => [lat, lon]);
      L.polyline(latLngs, { color: '#ffffff', weight: 7, opacity: 0.9 }).addTo(map);
      L.polyline(latLngs, { color: l.color, weight: 4, opacity: 0.95 }).addTo(map);
      bounds.extend(latLngs);
    }
    for (const p of pins) {
      L.marker([p.lat, p.lon], {
        icon: L.divIcon({
          className: '',
          html: `<div class="climb-pin" style="background:${p.color};color:${p.textColor}">${p.label}</div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        }),
      }).addTo(map);
    }
    if (start) {
      L.circleMarker([start.lat, start.lon], { radius: 7, color: '#fff', weight: 3, fillColor: '#1d1d1f', fillOpacity: 1 }).addTo(map);
    }
    map.fitBounds(bounds, { padding: [24, 24] });
    tiles.addTo(map);
  });
}

// ---------- Helfer ----------
function kpi(label, value, sub) {
  const box = document.createElement('div');
  box.className = 'kpi';
  box.innerHTML = '<div class="kpi-label"></div><div class="kpi-value"></div><div class="kpi-sub"></div>';
  box.children[0].textContent = label;
  box.children[1].textContent = value;
  box.children[2].textContent = sub;
  return box;
}

function categorySummary(climbs) {
  if (climbs.length === 0) return 'keine';
  const counts = new Map();
  for (const c of climbs) counts.set(c.category.label, (counts.get(c.category.label) || 0) + 1);
  return [...counts.entries()].map(([label, n]) => `${n}× ${label}`).join(', ');
}

function esc(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
