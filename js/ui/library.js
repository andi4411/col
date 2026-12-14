// Reiter "Meine Routen" und "Ordner": Listen anzeigen und Benutzeraktionen ausführen.
// Gespeichert wird ausschließlich über js/storage/storage.js.

import * as storage from '../storage/storage.js';
import { buildGpx, downloadGpx, fileNameFor } from '../logic/gpx.js';
import { buildFolderZip, downloadBlob } from '../logic/folderZip.js';
import { FOLDER_ROUTE_COLORS, BIKE_TYPES } from '../settings.js';
import { dateFmt, periodDays, periodText, dayLabel } from '../logic/folderDays.js';
import { thumbSvg, silhouetteFrom } from '../roadbook/coverArt.js';

const $ = (id) => document.getElementById(id);
const nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// hooks: { openRoute(route), showFolderMap(entries), hideFolderMap(), currentRouteId(),
//          routeDeleted(id), routeRenamed(route) }
let hooks = {};
let openFolderId = null;
let cache = { routes: [], folders: [] };

export function initLibrary(appHooks) {
  hooks = appHooks;

  // --- Sicherung ---
  $('export-btn').addEventListener('click', exportBackup);
  $('import-btn').addEventListener('click', () => $('import-file').click());
  $('import-file').addEventListener('change', importBackup);

  // --- Ordner ---
  $('new-folder-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = $('new-folder-name');
    const name = input.value.trim();
    if (!name) { input.focus(); return; }
    await guarded(async () => {
      const folder = await storage.saveFolder({ name, items: [] });
      input.value = '';
      await refreshLibrary();
      openFolder(folder.id);
    });
  });
  $('folder-back-btn').addEventListener('click', closeFolder);
  $('folder-name').addEventListener('change', () => updateOpenFolder((f) => {
    const name = $('folder-name').value.trim();
    if (name) f.name = name;
  }));
  $('folder-from').addEventListener('change', () => updateOpenFolder((f) => { f.dateFrom = $('folder-from').value || null; }));
  $('folder-to').addEventListener('change', () => updateOpenFolder((f) => { f.dateTo = $('folder-to').value || null; }));
  $('folder-sort-btn').addEventListener('click', () => updateOpenFolder((f) => {
    // stabil sortieren: Routen ohne Tag ans Ende, sonst Reihenfolge beibehalten
    f.items = f.items.map((item, i) => ({ item, i }))
      .sort((a, b) => (a.item.day ?? Infinity) - (b.item.day ?? Infinity) || a.i - b.i)
      .map(({ item }) => item);
  }));
  $('folder-add-btn').addEventListener('click', () => {
    const routeId = $('folder-add-select').value;
    if (routeId) updateOpenFolder((f) => { f.items.push({ routeId, day: null }); });
  });
  $('folder-zip-btn').addEventListener('click', downloadFolderZip);
  $('folder-pdf-btn').addEventListener('click', () => {
    if (openFolderId) openRoadbook({ folder: openFolderId });
  });
  $('folder-delete-btn').addEventListener('click', async () => {
    const folder = currentFolder();
    if (!folder) return;
    if (!confirm(`Ordner „${folder.name}“ löschen?\n\nDie Routen darin bleiben unter „Meine Routen“ erhalten.`)) return;
    await guarded(async () => {
      await storage.deleteFolder(folder.id);
      closeFolder();
      await refreshLibrary();
    });
  });
}

// Liest alles neu aus dem Speicher und zeichnet beide Reiter.
export async function refreshLibrary() {
  const [routes, folders] = await Promise.all([storage.listRoutes(), storage.listFolders()]);
  cache = { routes, folders };
  renderRouteList();
  renderFolderList();
  if (openFolderId) {
    if (currentFolder()) renderFolderDetail();
    else closeFolder();
  }
}

export function isFolderOpen() {
  return openFolderId !== null;
}

// Zeigt die Ordnerkarte erneut (z. B. nach Wechsel zurück in den Reiter "Ordner")
export function showOpenFolderOnMap() {
  if (openFolderId && currentFolder()) hooks.showFolderMap(folderMapEntries(currentFolder()));
}

// =============== Meine Routen ===============

function renderRouteList() {
  const list = $('route-list');
  list.innerHTML = '';
  $('routes-empty').hidden = cache.routes.length > 0;
  const currentId = hooks.currentRouteId?.();

  for (const route of cache.routes) {
    const item = document.createElement('li');
    item.className = 'saved-item' + (route.id === currentId ? ' current' : '');

    const title = document.createElement('button');
    title.type = 'button';
    title.className = 'saved-title';
    title.textContent = route.name;
    title.title = 'Route öffnen';
    title.addEventListener('click', () => hooks.openRoute(route));

    const meta = document.createElement('div');
    meta.className = 'saved-meta';
    meta.textContent = `${routeStatsText(route)} · gespeichert am ${dateFmt.format(new Date(route.createdAt))}`;

    const chips = document.createElement('div');
    chips.className = 'folder-chips';
    for (const folder of cache.folders.filter((f) => f.items.some((i) => i.routeId === route.id))) {
      const chip = document.createElement('span');
      chip.className = 'folder-chip';
      chip.textContent = `📁 ${folder.name}`;
      chips.appendChild(chip);
    }

    const actions = document.createElement('div');
    actions.className = 'saved-actions';
    actions.append(
      actionButton('Öffnen', () => hooks.openRoute(route)),
      actionButton('GPX', () => downloadRouteGpx(route)),
      actionButton('Roadbook-PDF', () => openRoadbook({ route: route.id })),
      actionButton('Umbenennen', () => renameRoute(route)),
      actionButton('Duplizieren', () => guarded(async () => {
        await storage.duplicateRoute(route.id);
        await refreshLibrary();
      })),
      actionButton('Löschen', () => deleteRoute(route), 'danger'),
    );

    item.append(title, meta, chips, actions, folderPicker(route));
    list.appendChild(item);
  }
}

// Aufklappbare Liste mit Häkchen: in welchen Ordnern liegt die Route?
function folderPicker(route) {
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'In Ordner legen …';
  details.appendChild(summary);
  if (cache.folders.length === 0) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'Noch keine Ordner – lege im Reiter „Ordner“ einen an.';
    details.appendChild(p);
  }
  for (const folder of cache.folders) {
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = folder.items.some((i) => i.routeId === route.id);
    box.addEventListener('change', () => guarded(async () => {
      await storage.setRouteInFolder(folder.id, route.id, box.checked);
      await refreshLibrary();
    }));
    label.append(box, folder.name);
    details.appendChild(label);
  }
  return details;
}

async function renameRoute(route) {
  const name = prompt('Neuer Name der Route:', route.name);
  if (name === null || !name.trim()) return;
  await guarded(async () => {
    const saved = await storage.renameRoute(route.id, name.trim());
    hooks.routeRenamed?.(saved);
    await refreshLibrary();
  });
}

async function deleteRoute(route) {
  const inFolders = cache.folders.filter((f) => f.items.some((i) => i.routeId === route.id)).length;
  const extra = inFolders ? `\n\nSie wird auch aus ${inFolders} Ordner${inFolders === 1 ? '' : 'n'} entfernt.` : '';
  if (!confirm(`Route „${route.name}“ endgültig löschen?${extra}\n\nDas kann nicht rückgängig gemacht werden (außer über eine Sicherungsdatei).`)) return;
  await guarded(async () => {
    await storage.deleteRoute(route.id);
    hooks.routeDeleted?.(route.id);
    await refreshLibrary();
  });
}

function downloadRouteGpx(route) {
  downloadGpx(buildGpx({
    name: route.name,
    coordinates: route.plan.coordinates,
    climbs: route.plan.climbs,
    description: `${routeStatsText(route)} – geplant mit COL (Route: OpenRouteService)`,
  }), route.name);
}

// =============== Ordner ===============

function renderFolderList() {
  const list = $('folder-list');
  list.innerHTML = '';
  $('folders-empty').hidden = cache.folders.length > 0;
  for (const folder of cache.folders) {
    const entries = folderEntries(folder);
    const totals = sumUp(entries);
    const item = document.createElement('li');
    item.className = 'saved-item';
    const title = document.createElement('button');
    title.type = 'button';
    title.className = 'saved-title';
    title.textContent = folder.name;
    title.addEventListener('click', () => openFolder(folder.id));
    const meta = document.createElement('div');
    meta.className = 'saved-meta';
    const period = periodText(folder);
    meta.textContent = `${entries.length} Route${entries.length === 1 ? '' : 'n'} · ${nf1.format(totals.distanceM / 1000)} km · ${nf0.format(totals.ascentM)} Hm`
      + (period ? ` · ${period}` : '');
    // Kleines Bild: echtes Höhenprofil der Routen + Motiv passend zum Ordnernamen
    const thumb = document.createElement('button');
    thumb.type = 'button';
    thumb.className = 'thumb-button';
    thumb.setAttribute('aria-label', `Ordner ${folder.name} öffnen`);
    thumb.innerHTML = folderThumb(folder);
    thumb.addEventListener('click', () => openFolder(folder.id));
    const text = document.createElement('div');
    text.append(title, meta);
    item.classList.add('folder-item');
    item.append(thumb, text);
    list.appendChild(item);
  }
}

function openFolder(id) {
  openFolderId = id;
  $('folder-overview').hidden = true;
  $('folder-detail').hidden = false;
  $('folder-message').textContent = '';
  renderFolderDetail();
}

function closeFolder() {
  openFolderId = null;
  $('folder-overview').hidden = false;
  $('folder-detail').hidden = true;
  hooks.hideFolderMap();
}

function currentFolder() {
  return cache.folders.find((f) => f.id === openFolderId) || null;
}

// Routen des Ordners in Ordner-Reihenfolge (Verknüpfungen auf gelöschte Routen werden übersprungen)
function folderEntries(folder) {
  const byId = new Map(cache.routes.map((r) => [r.id, r]));
  return folder.items
    .map((item, index) => ({ ...item, index, route: byId.get(item.routeId) }))
    .filter((e) => e.route);
}

function folderMapEntries(folder) {
  return folderEntries(folder).map((e, i) => ({
    id: e.route.id,
    label: (e.day ? `Tag ${e.day}: ` : '') + e.route.name,
    color: colorFor(i),
    coordinates: e.route.plan.coordinates,
  }));
}

const colorFor = (i) => FOLDER_ROUTE_COLORS[i % FOLDER_ROUTE_COLORS.length];

function renderFolderDetail() {
  const folder = currentFolder();
  if (!folder) return;
  const entries = folderEntries(folder);

  // Eingabefelder nur setzen, wenn der Nutzer gerade nicht darin tippt
  if (document.activeElement !== $('folder-name')) $('folder-name').value = folder.name;
  $('folder-from').value = folder.dateFrom || '';
  $('folder-to').value = folder.dateTo || '';

  // --- Übersicht oben ---
  const totals = sumUp(entries);
  const days = new Set(entries.map((e) => e.day).filter(Boolean));
  const kpis = $('folder-kpis');
  kpis.innerHTML = '';
  kpis.append(
    kpi('Distanz', `${nf1.format(totals.distanceM / 1000)} km`, `${entries.length} Route${entries.length === 1 ? '' : 'n'}`),
    kpi('Höhenmeter', `${nf0.format(totals.ascentM)} Hm`, 'Summe aller Routen'),
    kpi('Anstiege', nf0.format(totals.climbs), `${totals.uniqueClimbs} verschiedene`),
    kpi('Tage', days.size ? nf0.format(days.size) : '–', periodText(folder) || 'kein Zeitraum'),
  );

  // --- Liste der Routen ---
  const list = $('folder-routes');
  list.innerHTML = '';
  $('folder-routes-empty').hidden = entries.length > 0;
  const maxDay = Math.max(entries.length, periodDays(folder), ...entries.map((e) => e.day || 0), 1);

  entries.forEach((entry, i) => {
    const item = document.createElement('li');
    item.className = 'folder-route';

    const dot = document.createElement('span');
    dot.className = 'color-dot';
    dot.style.background = colorFor(i);

    const body = document.createElement('div');
    const title = document.createElement('button');
    title.type = 'button';
    title.className = 'saved-title';
    title.textContent = entry.route.name;
    title.addEventListener('click', () => hooks.openRoute(entry.route));
    const meta = document.createElement('div');
    meta.className = 'saved-meta';
    meta.textContent = routeStatsText(entry.route);

    const daySelect = document.createElement('select');
    daySelect.setAttribute('aria-label', `Tag für ${entry.route.name}`);
    daySelect.append(new Option('ohne Tag', ''));
    for (let d = 1; d <= maxDay; d++) daySelect.append(new Option(dayLabel(folder, d), String(d)));
    daySelect.value = entry.day ? String(entry.day) : '';
    daySelect.addEventListener('change', () => updateOpenFolder((f) => {
      f.items[entry.index].day = daySelect.value ? Number(daySelect.value) : null;
    }));

    const actions = document.createElement('div');
    actions.className = 'saved-actions';
    actions.append(actionButton('Aus Ordner entfernen', () => updateOpenFolder((f) => {
      f.items.splice(entry.index, 1);
    }), 'danger'));

    body.append(title, meta, daySelect, actions);

    const move = document.createElement('div');
    move.className = 'move-buttons';
    const up = moveButton('▲', `${entry.route.name} nach oben`, i === 0, () => swap(entries[i - 1].index, entry.index));
    const down = moveButton('▼', `${entry.route.name} nach unten`, i === entries.length - 1, () => swap(entry.index, entries[i + 1].index));
    move.append(up, down);

    item.append(dot, body, move);
    list.appendChild(item);
  });

  // --- Auswahl "Route hinzufügen": nur Routen, die noch nicht im Ordner sind ---
  const select = $('folder-add-select');
  select.innerHTML = '';
  const inFolder = new Set(folder.items.map((i) => i.routeId));
  const candidates = cache.routes.filter((r) => !inFolder.has(r.id));
  select.append(new Option(candidates.length ? 'Route auswählen …' : (cache.routes.length ? 'Alle Routen sind schon drin' : 'Noch keine Routen gespeichert'), ''));
  for (const r of candidates) select.append(new Option(r.name, r.id));
  select.disabled = candidates.length === 0;
  $('folder-add-btn').disabled = candidates.length === 0;
  $('folder-zip-btn').disabled = entries.length === 0;
  $('folder-pdf-btn').disabled = entries.length === 0;
  $('folder-thumb').innerHTML = folderThumb(folder);
  $('folder-sort-btn').disabled = entries.length < 2;

  hooks.showFolderMap(folderMapEntries(folder));
}

function swap(indexA, indexB) {
  updateOpenFolder((f) => {
    [f.items[indexA], f.items[indexB]] = [f.items[indexB], f.items[indexA]];
  });
}

// Ändert den offenen Ordner, speichert ihn und zeichnet neu
async function updateOpenFolder(change) {
  const folder = currentFolder();
  if (!folder) return;
  const copy = structuredClone(folder);
  change(copy);
  if (copy.dateFrom && copy.dateTo && copy.dateTo < copy.dateFrom) {
    setFolderMessage('Das Ende des Zeitraums liegt vor dem Anfang – bitte prüfen.', 'error');
    renderFolderDetail();
    return;
  }
  await guarded(async () => {
    await storage.saveFolder(copy);
    setFolderMessage('', '');
    await refreshLibrary();
  });
}

async function downloadFolderZip() {
  const folder = currentFolder();
  if (!folder) return;
  const entries = folderEntries(folder);
  if (entries.length === 0) return;
  setFolderMessage('ZIP-Datei wird erstellt …', '');
  try {
    const blob = await buildFolderZip(entries.map((e) => ({ route: e.route, day: e.day })));
    downloadBlob(blob, `${fileNameFor(folder.name)}.zip`);
    setFolderMessage(`${entries.length} GPX-Datei${entries.length === 1 ? '' : 'en'} als ZIP heruntergeladen.`, 'ok');
  } catch (error) {
    setFolderMessage(error.message, 'error');
  }
}

function setFolderMessage(text, kind) {
  $('folder-message').textContent = text;
  $('folder-message').className = `form-message ${kind}`;
}

// =============== Roadbook-PDF und Vorschaubilder ===============

// Öffnet die Roadbook-Druckseite in einem neuen Tab
function openRoadbook({ route, folder }) {
  const query = route ? `route=${encodeURIComponent(route)}` : `folder=${encodeURIComponent(folder)}`;
  window.open(`roadbook.html?${query}`, '_blank');
}

// Vorschaubild je Ordner; wird zwischengespeichert, solange sich die Routen nicht ändern
const thumbCache = new Map();
function folderThumb(folder) {
  const routes = folderEntries(folder).map((e) => e.route);
  const key = `${folder.id}|${folder.name}|${routes.map((r) => r.id).join(',')}`;
  // Nur das (rechenintensive) Höhenprofil merken; das Bild selbst wird jedes Mal neu gebaut
  if (!thumbCache.has(key)) thumbCache.set(key, silhouetteFrom(routes.map((r) => r.plan.coordinates)));
  return thumbSvg({ name: folder.name, silhouette: thumbCache.get(key), seed: folder.id });
}

// =============== Sicherung ===============

async function exportBackup() {
  await guarded(async () => {
    const data = await storage.exportAll();
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const today = new Date().toISOString().slice(0, 10);
    downloadBlob(blob, `roadbook-sicherung-${today}.json`);
    setBackupMessage(`Gesichert: ${data.routes.length} Routen, ${data.folders.length} Ordner, ${data.climbsDone.length} geschaffte Anstiege, ${data.climbFolders.length} Anstiege-Ordner.`, 'ok');
  }, setBackupMessage);
}

async function importBackup(event) {
  const file = event.target.files[0];
  event.target.value = ''; // gleiche Datei später erneut wählbar
  if (!file) return;
  try {
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      throw new Error('Die Datei ist keine gültige Sicherungsdatei (kein JSON).');
    }
    const { routes, folders, climbsDone, climbFolders } = storage.validateBackup(data);
    const known = new Set([...cache.routes.map((r) => r.id), ...cache.folders.map((f) => f.id)]);
    const overwrite = [...routes, ...folders].filter((x) => known.has(x.id)).length;
    const question = `Sicherung vom ${data.exportedAt ? dateFmt.format(new Date(data.exportedAt)) : '?'} einlesen?\n\n`
      + `${routes.length} Routen, ${folders.length} Ordner, ${climbsDone.length} geschaffte Anstiege und ${climbFolders.length} Anstiege-Ordner werden zu deinen Daten hinzugefügt.`
      + (overwrite ? `\n${overwrite} davon gibt es schon – sie werden durch den Stand aus der Sicherung ersetzt.` : '');
    if (!confirm(question)) return;
    const result = await storage.importAll(data);
    await refreshLibrary();
    setBackupMessage(`Eingelesen: ${result.routes} Routen, ${result.folders} Ordner, ${result.climbsDone} geschaffte Anstiege, ${result.climbFolders} Anstiege-Ordner.`, 'ok');
  } catch (error) {
    setBackupMessage(error.message, 'error');
  }
}

function setBackupMessage(text, kind = 'error') {
  $('backup-message').textContent = text;
  $('backup-message').className = `form-message ${kind}`;
}

// =============== Helfer ===============

function routeStatsText(route) {
  const s = route.stats;
  const bike = BIKE_TYPES[route.bikeType] || BIKE_TYPES.road; // ältere Routen = Rennrad
  return `${bike.label} · ${nf1.format(s.distanceM / 1000)} km · ${nf0.format(s.ascentM)} Hm · ${s.climbCount} Anstieg${s.climbCount === 1 ? '' : 'e'}`;
}

function sumUp(entries) {
  const names = new Set();
  let distanceM = 0; let ascentM = 0; let climbs = 0;
  for (const { route } of entries) {
    distanceM += route.stats.distanceM;
    ascentM += route.stats.ascentM;
    climbs += route.stats.climbCount;
    for (const c of route.plan.climbs) if (!c.missing) names.add(c.id || c.name);
  }
  return { distanceM, ascentM, climbs, uniqueClimbs: names.size };
}

function kpi(label, value, sub) {
  const box = document.createElement('div');
  box.className = 'kpi';
  box.innerHTML = '<div class="kpi-label"></div><div class="kpi-value"></div><div class="kpi-sub"></div>';
  box.children[0].textContent = label;
  box.children[1].textContent = value;
  box.children[2].textContent = sub;
  return box;
}

function actionButton(text, onClick, extraClass = '') {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `link-button ${extraClass}`.trim();
  b.textContent = text;
  b.addEventListener('click', onClick);
  return b;
}

function moveButton(text, label, disabled, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.setAttribute('aria-label', label);
  b.disabled = disabled;
  b.addEventListener('click', onClick);
  return b;
}

// Fängt Fehler ab und zeigt sie verständlich an, statt still zu scheitern
async function guarded(action, report) {
  try {
    await action();
  } catch (error) {
    const text = `Speichern fehlgeschlagen: ${error.message || error}`;
    if (report) report(text, 'error');
    else alert(text);
  }
}
