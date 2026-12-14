// Reiter „Anstiege“: Verzeichnis der Anstiege Europas mit „Geschafft“-Häkchen, Abzeichen,
// Anstiege-Ordnern, Filtern/Sortieren/Gruppieren, Karte und Poster.
// Die Zahlen sind fest in data/anstiege.json gespeichert (einmal berechnet mit anstiege-bauen.html)
// und werden hier nur angezeigt. Häkchen speichert js/storage/storage.js (IndexedDB, mit Sicherung).

import {
  loadDirectory, applyFilter, groupClimbs, countryOptions, regionOptions, totals, evaluateBadges,
  SORTS, GROUPS, DEFAULT_FILTER, folderDateText,
} from '../logic/climbDirectory.js';
import { CATEGORIES, NO_CATEGORY } from '../logic/categories.js';
import {
  listDoneClimbs, setClimbDone, listClimbFolders, saveClimbFolder, deleteClimbFolder, setClimbInFolder,
} from '../storage/storage.js';
import { categoryBadge } from './climbList.js';
import { quaeldichUrl } from '../api/quaeldich.js';
import { contourMountainSvg, badgeSvg, checkSvg, flagSvg } from './contourArt.js';
import { DONE_COLOR } from '../settings.js';
import { escapeHtml } from './map.js';

const nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const FILTER_KEY = 'col-anstiege-filter';
const $ = (id) => document.getElementById(id);

let map = null;
let layer = null;
let dir = null;         // { climbs, data }
let done = new Map();   // id → doneAt
let folders = [];       // Anstiege-Ordner { id, name, dateFrom, dateTo, climbIds }
let filter = { ...DEFAULT_FILTER };
let openPicker = null;  // id des Anstiegs, dessen Ordner-Auswahl gerade offen ist
let controlsReady = false;
let visible = false;
const lines = new Map(); // id → Leaflet-Linie

// Einmal beim Start der App: Karte merken
export function initDirectory(leafletMap) {
  map = leafletMap;
  try {
    filter = { ...DEFAULT_FILTER, ...JSON.parse(localStorage.getItem(FILTER_KEY) || '{}') };
  } catch { /* gespeicherter Filter unlesbar → Standard */ }
}

// Reiter wird geöffnet
export async function showDirectory() {
  visible = true;
  try {
    dir = await loadDirectory();
    done = await listDoneClimbs();
    folders = await listClimbFolders();
  } catch (error) {
    $('dir-summary').textContent = error.message;
    return;
  }
  if (!controlsReady) setupControls();
  $('dir-summary').hidden = true;
  $('dir-hero').hidden = false;
  $('dir-badges-box').hidden = false;
  $('dir-folders').hidden = false;
  $('dir-controls').hidden = false;
  $('dir-source').innerHTML = 'Pässe: <a href="https://www.quaeldich.de/" target="_blank" rel="noopener">quaeldich.de</a> (ODbL). '
    + 'Länge, Höhenmeter und Steigung sind aus echten Radrouten berechnet (OpenRouteService, Höhen daraus, über 200 m geglättet); '
    + `max. Steigung = steilster 500-m-Abschnitt, Kategorie aus Länge × Ø-Steigung. Stand: ${dir.data.builtAt || '?'}.`;
  render(true);
}

// Reiter wird verlassen: Linien von der Karte nehmen
export function hideDirectory() {
  visible = false;
  for (const l of [layer, endpointLayer, focusLayer]) l?.remove();
  layer = endpointLayer = focusLayer = null;
}

// ---------- Bedienelemente ----------

function fillSelect(select, options, value) {
  select.replaceChildren(...options.map(([v, label]) => {
    const o = document.createElement('option');
    o.value = v;
    o.textContent = label;
    return o;
  }));
  select.value = options.some(([v]) => v === value) ? value : options[0][0];
}

function updateRegionSelect() {
  const regions = regionOptions(dir.climbs, filter.country);
  if (!regions.includes(filter.region)) filter.region = '';
  fillSelect($('dir-region'), [['', 'alle'], ...regions.map((r) => [r, r])], filter.region);
}

function syncControls() {
  $('dir-q').value = filter.q;
  for (const b of document.querySelectorAll('.dir-seg button')) b.setAttribute('aria-pressed', String(b.dataset.status === filter.status));
  fillSelect($('dir-country'), [['', 'alle'], ...countryOptions(dir.climbs).map((c) => [c.code, c.name])], filter.country);
  updateRegionSelect();
  fillSelect($('dir-cat'), [['', 'alle'], ...[...CATEGORIES, NO_CATEGORY].map((c) => [c.id, c.label])], filter.cat);
  fillSelect($('dir-group'), Object.entries(GROUPS).map(([k, g]) => [k, g.label]), filter.group);
  fillSelect($('dir-sort'), Object.entries(SORTS).map(([k, s]) => [k, s.label]), filter.sort);
  $('dir-dir').textContent = filter.dir === 'desc' ? '↓' : '↑';
  $('dir-dir').title = filter.dir === 'desc' ? 'absteigend (größte zuerst)' : 'aufsteigend (kleinste zuerst)';
}

function setupControls() {
  controlsReady = true;
  syncControls();
  const changed = () => { saveFilter(); render(true); };
  let typing;
  $('dir-q').addEventListener('input', () => {
    clearTimeout(typing);
    typing = setTimeout(() => { filter.q = $('dir-q').value; changed(); }, 200);
  });
  for (const b of document.querySelectorAll('.dir-seg button')) {
    b.addEventListener('click', () => { filter.status = b.dataset.status; syncControls(); changed(); });
  }
  $('dir-country').addEventListener('change', () => { filter.country = $('dir-country').value; updateRegionSelect(); changed(); });
  $('dir-region').addEventListener('change', () => { filter.region = $('dir-region').value; changed(); });
  $('dir-cat').addEventListener('change', () => { filter.cat = $('dir-cat').value; changed(); });
  $('dir-group').addEventListener('change', () => { filter.group = $('dir-group').value; changed(); });
  $('dir-sort').addEventListener('change', () => {
    filter.sort = $('dir-sort').value;
    // Zahlen: größte zuerst ist meist gewünscht, Name: A–Z
    filter.dir = SORTS[filter.sort].text && filter.sort !== 'done' ? 'asc' : 'desc';
    syncControls();
    changed();
  });
  $('dir-dir').addEventListener('click', () => { filter.dir = filter.dir === 'desc' ? 'asc' : 'desc'; syncControls(); changed(); });
  $('dir-reset').addEventListener('click', () => { filter = { ...DEFAULT_FILTER }; syncControls(); changed(); });
  $('dir-poster').addEventListener('click', openPoster);
  setupFolderControls(changed);
}

// ---------- Anstiege-Ordner ----------

function currentFolder() {
  return folders.find((f) => f.id === filter.folder) || null;
}

async function reloadFolders() {
  folders = await listClimbFolders();
  if (filter.folder && !currentFolder()) filter.folder = '';
}

// Fragt nach einem Namen und legt einen Ordner an; gibt ihn zurück (oder null)
async function createFolder() {
  const name = prompt('Name des neuen Ordners (z. B. „Trainingslager Mallorca 2026“):');
  if (name === null || !name.trim()) return null;
  try {
    const folder = await saveClimbFolder({ name: name.trim() });
    await reloadFolders();
    return folder;
  } catch (error) {
    alert(`Ordner konnte nicht angelegt werden: ${error.message}`);
    return null;
  }
}

const FOLDERS_OPEN_KEY = 'col-anstiege-ordner-offen';

function setupFolderControls(changed) {
  // auf-/zugeklappt merken
  const box = $('dir-folders');
  box.open = localStorage.getItem(FOLDERS_OPEN_KEY) !== '0';
  box.addEventListener('toggle', () => {
    try { localStorage.setItem(FOLDERS_OPEN_KEY, box.open ? '1' : '0'); } catch { /* egal */ }
  });
  $('dir-folder-new').addEventListener('click', async () => {
    const folder = await createFolder();
    if (!folder) return;
    filter.folder = folder.id;
    changed();
  });
  // Name und Zeitraum direkt speichern
  const saveInfo = async () => {
    const folder = currentFolder();
    if (!folder) return;
    const name = $('dir-folder-name').value.trim() || folder.name;
    let from = $('dir-folder-from').value || null;
    let to = $('dir-folder-to').value || null;
    if (from && to && to < from) [from, to] = [to, from];
    await saveClimbFolder({ ...folder, name, dateFrom: from, dateTo: to });
    await reloadFolders();
    render(false);
  };
  $('dir-folder-name').addEventListener('change', saveInfo);
  $('dir-folder-from').addEventListener('change', saveInfo);
  $('dir-folder-to').addEventListener('change', saveInfo);
  $('dir-folder-delete').addEventListener('click', async () => {
    const folder = currentFolder();
    if (!folder) return;
    if (!confirm(`Ordner „${folder.name}“ löschen?\n\nDie Anstiege und deine Häkchen bleiben erhalten.`)) return;
    await deleteClimbFolder(folder.id);
    filter.folder = '';
    await reloadFolders();
    changed();
  });
  $('dir-folder-chips').addEventListener('click', (event) => {
    const chip = event.target.closest('[data-folder]');
    if (!chip) return;
    filter.folder = chip.dataset.folder;
    changed();
  });
}

function renderFolders() {
  const known = new Set(dir.climbs.map((c) => c.id));
  const chip = (id, label, sub, pressed) => `<button type="button" class="dir-folder-chip" data-folder="${escapeHtml(id)}" aria-pressed="${pressed}">
      <span>${escapeHtml(label)}</span><small>${escapeHtml(sub)}</small></button>`;
  const doneTotal = dir.climbs.filter((c) => done.has(c.id)).length;
  $('dir-folder-chips').innerHTML = chip('', 'Alle Anstiege', `${doneTotal}/${dir.climbs.length}`, !filter.folder)
    + folders.map((f) => {
      const ids = f.climbIds.filter((id) => known.has(id));
      const d = ids.filter((id) => done.has(id)).length;
      const when = folderDateText(f);
      return chip(f.id, f.name, `${when ? `${when} · ` : ''}${d}/${ids.length}`, filter.folder === f.id);
    }).join('');
  const folder = currentFolder();
  // Kopfzeile zeigt auch zugeklappt, ob gerade ein Ordner gewählt ist (wirkt wie ein Filter)
  const n = folders.length;
  $('dir-folders-count').textContent = `${n === 1 ? '1 Ordner' : `${n} Ordner`}${folder ? ` · gewählt: ${folder.name}` : ''}`;
  $('dir-folder-info').hidden = !folder;
  if (folder) {
    if (document.activeElement !== $('dir-folder-name')) $('dir-folder-name').value = folder.name;
    $('dir-folder-from').value = folder.dateFrom || '';
    $('dir-folder-to').value = folder.dateTo || '';
  }
}

// Aufklappbare Auswahl beim Anstieg: in welchen Ordnern liegt er?
function pickerHtml(c) {
  const rows = folders.map((f) => `<label><input type="checkbox" data-folder-toggle="${escapeHtml(f.id)}"
      ${f.climbIds.includes(c.id) ? 'checked' : ''}> ${escapeHtml(f.name)}</label>`).join('');
  return `<div class="dir-folder-picker">
    ${rows || '<p class="hint">Noch keine Ordner.</p>'}
    <button type="button" class="link-button" data-folder-create>+ Neuer Ordner …</button>
  </div>`;
}

function saveFilter() {
  try { localStorage.setItem(FILTER_KEY, JSON.stringify(filter)); } catch { /* egal */ }
}

function openPoster() {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(filter)) if (v !== '' && v !== DEFAULT_FILTER[k]) params.set(k, v);
  if (!params.has('group')) params.set('group', filter.group);
  window.open(`poster.html?${params}`, '_blank', 'noopener');
}

// ---------- Anzeige ----------

function render(fitMap = false) {
  const folder = currentFolder();
  const list = applyFilter(dir.climbs, filter, done, folder);
  renderHero();
  renderBadges();
  renderFolders();
  const doneInList = list.filter((c) => done.has(c.id)).length;
  $('dir-count').textContent = folder
    ? `${list.length} von ${folder.climbIds.length} Auffahrten im Ordner · ${doneInList} geschafft`
    : `${list.length} von ${dir.climbs.length} Auffahrten · ${doneInList} geschafft`;
  renderList(list);
  renderMap(list, fitMap);
}

function renderHero() {
  const doneList = dir.climbs.filter((c) => done.has(c.id));
  const t = totals(doneList);
  const share = dir.climbs.length ? doneList.length / dir.climbs.length : 0;
  const passTotal = new Set(dir.climbs.map((c) => c.slug)).size;
  $('dir-hero').innerHTML = `
    <div class="hero-top">
      <div>
        <div class="hero-label">Trophäenschrank</div>
        <div class="hero-big"><strong>${doneList.length}</strong><span> / ${dir.climbs.length}</span></div>
        <div class="hero-sub">Auffahrten geschafft · ${t.passes} von ${passTotal} Pässen</div>
      </div>
      <div class="hero-ring" style="--p:${(share * 100).toFixed(1)}">
        <span>${Math.round(share * 100)} %</span>
      </div>
    </div>
    <div class="hero-bar"><span style="width:${(share * 100).toFixed(1)}%"></span></div>
    <div class="hero-stats">
      <div><b>${nf0.format(t.gainM)}</b><span>Höhenmeter</span></div>
      <div><b>${nf1.format(t.lengthM / 1000)}</b><span>km bergauf</span></div>
      <div><b>${t.highest ? nf0.format(t.highest.topEle) : '–'}</b><span>${t.highest ? `m · ${escapeHtml(t.highest.name)}` : 'höchster Punkt'}</span></div>
    </div>`;
}

function renderBadges() {
  const badges = evaluateBadges(dir.climbs, done);
  const earned = badges.filter((b) => b.tier >= 0).length;
  $('dir-badges-count').textContent = `${earned} von ${badges.length}`;
  // Erreichte zuerst (höchste Stufe vorn), dann die, die am nächsten dran sind
  const sorted = [...badges].sort((a, b) => (b.tier - a.tier) || (b.value / (b.next || 1)) - (a.value / (a.next || 1)));
  $('dir-badges').innerHTML = sorted.map((b) => {
    const goal = b.next ?? b.reached;
    const progress = b.next ? Math.min(1, b.value / b.next) : 1;
    const valueText = b.metric === 'gain' ? nf0.format(b.value) : b.value;
    const goalText = b.metric === 'gain' ? nf0.format(goal) : goal;
    const status = b.tier >= 0
      ? `${b.tierName}${b.next ? ` · ${valueText}/${goalText} bis ${['Silber', 'Gold', 'Platin', 'Diamant'][b.tier]}` : ' · höchste Stufe!'}`
      : `${valueText}/${goalText}`;
    return `<div class="badge-card${b.tier >= 0 ? ' earned' : ''}" title="${escapeHtml(`${b.title}: ${b.text}. Stufen: ${b.tiers.map((x) => nf0.format(x)).join(' / ')}`)}">
      ${badgeSvg(b, { size: 56 })}
      <div class="badge-title">${escapeHtml(b.title)}</div>
      <div class="badge-status">${escapeHtml(status)}</div>
      <div class="badge-progress"><span style="width:${(progress * 100).toFixed(0)}%;${b.color ? `background:${b.color}` : ''}"></span></div>
    </div>`;
  }).join('');
}

function renderList(list) {
  const box = $('dir-list');
  if (list.length === 0) {
    box.innerHTML = currentFolder() && currentFolder().climbIds.length === 0
      ? '<p class="hint">Dieser Ordner ist noch leer. Wähle oben „Alle Anstiege“ und lege Anstiege über das Ordner-Symbol hinein.</p>'
      : '<p class="hint">Keine Auffahrt passt zu diesem Filter.</p>';
    return;
  }
  const maxGain = Math.max(...list.map((c) => c.gainM));
  const parts = [];
  for (const group of groupClimbs(list, filter.group)) {
    if (group.title) {
      const doneCount = group.climbs.filter((c) => done.has(c.id)).length;
      parts.push(`<h3 class="dir-group">${group.country ? flagSvg(group.country, 12) : ''}${escapeHtml(group.title)}
        <span class="dir-group-count">${doneCount}/${group.climbs.length}</span></h3>`);
    }
    for (const c of group.climbs) parts.push(itemHtml(c, maxGain));
  }
  box.innerHTML = parts.join('');
  for (const el of box.querySelectorAll('.dir-item')) {
    const id = el.dataset.id;
    el.querySelector('.dir-check').addEventListener('click', (event) => { event.stopPropagation(); toggleDone(id); });
    el.querySelector('.dir-folder-btn').addEventListener('click', (event) => {
      event.stopPropagation();
      openPicker = openPicker === id ? null : id;
      rerenderKeepingScroll();
    });
    const picker = el.querySelector('.dir-folder-picker');
    if (picker) {
      picker.addEventListener('click', (event) => event.stopPropagation());
      for (const box of picker.querySelectorAll('[data-folder-toggle]')) {
        box.addEventListener('change', async () => {
          try {
            await setClimbInFolder(box.dataset.folderToggle, id, box.checked);
          } catch (error) {
            alert(`Konnte nicht gespeichert werden: ${error.message}`);
          }
          await reloadFolders();
          rerenderKeepingScroll();
        });
      }
      picker.querySelector('[data-folder-create]').addEventListener('click', async () => {
        const folder = await createFolder();
        if (!folder) return;
        await setClimbInFolder(folder.id, id, true);
        await reloadFolders();
        rerenderKeepingScroll();
      });
    }
    el.addEventListener('click', (event) => {
      if (event.target.closest('a')) return;
      focusOnMap(id);
    });
  }
}

// Neu zeichnen, ohne dass die Liste nach oben springt
function rerenderKeepingScroll() {
  const panel = $('dir-list').closest('.panel');
  const scroll = panel?.scrollTop;
  const pageScroll = window.scrollY;
  render(false);
  if (panel && scroll != null) panel.scrollTop = scroll;
  window.scrollTo(0, pageScroll);
}

function itemHtml(c, maxGain) {
  const isDone = done.has(c.id);
  const badge = categoryBadge(c.category).outerHTML;
  const doneDate = isDone && done.get(c.id) ? new Date(done.get(c.id)).toLocaleDateString('de-DE') : null;
  const art = contourMountainSvg(c, {
    width: 96, height: 58, layers: 5,
    stroke: isDone ? DONE_COLOR : '#172a45',
    heightShare: 0.35 + 0.65 * (c.gainM / maxGain),
  });
  const inFolders = folders.filter((f) => f.climbIds.includes(c.id));
  const folderChips = inFolders.length
    ? `<div class="dir-in-folders">${inFolders.map((f) => `<span>${escapeHtml(f.name)}</span>`).join('')}</div>` : '';
  const pickerOpen = openPicker === c.id;
  return `<div class="dir-item${isDone ? ' done' : ''}" data-id="${escapeHtml(c.id)}">
    <button type="button" class="dir-folder-btn${inFolders.length ? ' has' : ''}" aria-expanded="${pickerOpen}"
      title="In Ordner legen …" aria-label="${escapeHtml(c.name)} in Ordner legen">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7.5a1.5 1.5 0 0 1 1.5-1.5h4.2l2 2h8.8A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/>${inFolders.length ? '' : '<path d="M12 11v5M9.5 13.5h5"/>'}</svg>
    </button>
    <div class="dir-art">${art}</div>
    <div class="dir-body">
      <div class="dir-head"><strong>${escapeHtml(c.name)}</strong>${badge}</div>
      <div class="dir-sub">${flagSvg(c.country, 10)} ${c.approach ? `ab ${escapeHtml(c.approach)} · ` : ''}${escapeHtml(c.regionName)}</div>
      <div class="dir-facts"><b>${nf1.format(c.lengthM / 1000)}</b> km · <b>${nf0.format(c.gainM)}</b> Hm · Ø <b>${nf1.format(c.avgGradient)}</b> % · max. ${nf1.format(c.maxGradient)} %</div>
      <div class="dir-meta">Passhöhe ${nf0.format(c.topEle)} m${c.unpavedM > 200 ? ` · ${nf1.format(c.unpavedM / 1000)} km unbefestigt` : ''}
        · <a href="${quaeldichUrl(c.slug)}" target="_blank" rel="noopener">quäldich</a>${doneDate ? ` · <span class="dir-done-date">geschafft (eingetragen ${doneDate})</span>` : ''}</div>
    </div>
    <button type="button" class="dir-check" aria-pressed="${isDone}" title="${isDone ? 'Häkchen entfernen' : 'Als geschafft markieren'}"
      aria-label="${escapeHtml(c.name)} ${isDone ? 'nicht mehr als geschafft markieren' : 'als geschafft markieren'}">
      ${isDone ? checkSvg(DONE_COLOR, 30) : '<span class="dir-check-empty"></span>'}
    </button>
    ${folderChips}
    ${pickerOpen ? pickerHtml(c) : ''}
  </div>`;
}

async function toggleDone(id) {
  const nowDone = !done.has(id);
  const before = evaluateBadges(dir.climbs, done);
  try {
    await setClimbDone(id, nowDone);
  } catch (error) {
    alert(`Konnte nicht gespeichert werden: ${error.message}`);
    return;
  }
  done = await listDoneClimbs();
  const after = evaluateBadges(dir.climbs, done);
  const scroll = $('dir-list').closest('.panel')?.scrollTop;
  render(false);
  const panel = $('dir-list').closest('.panel');
  if (panel && scroll != null) panel.scrollTop = scroll;
  if (nowDone) {
    // Neue Abzeichen-Stufe? Kurz feiern.
    const upgrades = after.filter((b, i) => b.tier > before[i].tier);
    const item = document.querySelector(`.dir-item[data-id="${CSS.escape(id)}"]`);
    item?.classList.add('just-done');
    if (upgrades.length) celebrate(upgrades);
  }
}

// Kleine Einblendung bei einem neuen Abzeichen
function celebrate(upgrades) {
  // Mehrere Einblendungen stapeln sich untereinander statt sich zu überdecken
  let stack = document.querySelector('.toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.className = 'toast-stack';
    document.body.appendChild(stack);
  }
  const toast = document.createElement('div');
  toast.className = 'badge-toast';
  toast.innerHTML = upgrades.map((b) => `${badgeSvg(b, { size: 44 })}<div><div class="toast-kicker">Neues Abzeichen!</div>
    <strong>${escapeHtml(b.title)}</strong> – ${escapeHtml(b.tierName)}</div>`).join('');
  stack.appendChild(toast);
  setTimeout(() => toast.classList.add('out'), 3200);
  setTimeout(() => toast.remove(), 3800);
}

// ---------- Karte ----------

// Start- und Zielmarken: klein für alle Auffahrten ab Zoom 11, groß mit Namen für die angeklickte
const ENDPOINT_MIN_ZOOM = 11;
let endpointLayer = null;  // kleine Marken (alle sichtbaren Auffahrten)
let focusLayer = null;     // große Marken der gewählten Auffahrt
let focusedId = null;
let shownClimbs = new Map(); // id → Auffahrt (aktuell auf der Karte)
let zoomHooked = false;

// Kleine runde „Start“-Marke bzw. Zielflagge (Schachbrett) als SVG
function startSvg(size) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 20 20" aria-hidden="true">
    <circle cx="10" cy="10" r="8.5" fill="#fff" stroke="#172a45" stroke-width="2"/>
    <path d="M8 6.2v7.6l6-3.8z" fill="#172a45"/></svg>`;
}
function finishSvg(size) {
  // Fahnenmast + Schachbrettfahne; Spitze des Masts = Passhöhe (unten links)
  const sq = [];
  for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) {
    if ((r + k) % 2 === 0) sq.push(`<rect x="${5 + k * 3}" y="${2 + r * 3}" width="3" height="3"/>`);
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 20 20" aria-hidden="true">
    <rect x="4" y="1.5" width="13" height="9.5" fill="#fff" stroke="#172a45" stroke-width="1"/>
    <g fill="#172a45">${sq.join('')}</g>
    <path d="M4.5 1v18" stroke="#172a45" stroke-width="1.8" stroke-linecap="round"/></svg>`;
}

function endpointIcon(kind, size, label = '') {
  const svg = kind === 'start' ? startSvg(size) : finishSvg(size);
  // Start: Mitte auf dem Punkt; Ziel: Fuß des Fahnenmasts auf dem Punkt
  const anchor = kind === 'start' ? [size / 2, size / 2] : [size * 0.225, size * 0.95];
  return L.divIcon({
    className: `climb-endpoint ${kind}${label ? ' labelled' : ''}`,
    html: `${svg}${label ? `<span class="climb-endpoint-label">${label}</span>` : ''}`,
    iconSize: [size, size],
    iconAnchor: anchor,
  });
}

function renderMap(list, fit) {
  if (!map || !visible) return;
  if (layer) layer.remove();
  lines.clear();
  shownClimbs = new Map(list.map((c) => [c.id, c]));
  layer = L.layerGroup().addTo(map);
  if (!zoomHooked) {
    zoomHooked = true;
    map.on('zoomend moveend', () => { if (visible) { renderEndpoints(); renderFocus(); } });
  }
  const bounds = L.latLngBounds([]);
  for (const c of list) {
    const isDone = done.has(c.id);
    const latLngs = c.line.map(([lat, lon]) => [lat, lon]);
    const line = L.polyline(latLngs, {
      color: isDone ? DONE_COLOR : c.category.color,
      weight: isDone ? 5 : 4,
      opacity: isDone ? 0.95 : 0.8,
    }).addTo(layer);
    const tip = escapeHtml(`${c.name}${c.approach ? ` (ab ${c.approach})` : ''}${isDone ? ' ✓' : ''}`);
    const top = L.circleMarker([c.top.lat, c.top.lon], {
      radius: 4, color: '#172a45', weight: 1.5, fillColor: isDone ? DONE_COLOR : '#ffffff', fillOpacity: 1,
    }).addTo(layer).bindTooltip(tip);
    line.bindTooltip(tip, { sticky: true });
    const pick = () => {
      const el = document.querySelector(`.dir-item[data-id="${CSS.escape(c.id)}"]`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      highlight(c.id);
    };
    line.on('click', pick);
    top.on('click', pick);
    lines.set(c.id, line);
    bounds.extend(line.getBounds());
  }
  if (focusedId && !shownClimbs.has(focusedId)) focusedId = null;
  renderEndpoints();
  renderFocus();
  if (fit && bounds.isValid()) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 12 });
}

// Kleine Start-/Zielmarken für alle Auffahrten im sichtbaren Kartenausschnitt (erst ab Zoom 11)
function renderEndpoints() {
  if (endpointLayer) endpointLayer.remove();
  endpointLayer = null;
  if (!map || !visible || map.getZoom() < ENDPOINT_MIN_ZOOM) return;
  endpointLayer = L.layerGroup().addTo(map);
  const view = map.getBounds().pad(0.2);
  for (const c of shownClimbs.values()) {
    if (c.id === focusedId) continue; // die gewählte hat große Marken
    const foot = [c.line[0][0], c.line[0][1]];
    const end = c.line[c.line.length - 1];
    const topLL = [end[0], end[1]];
    if (!view.contains(foot) && !view.contains(topLL)) continue;
    const name = c.approach ? `Start ${c.approach}` : 'Start';
    L.marker(foot, { icon: endpointIcon('start', 16), keyboard: false, zIndexOffset: 400 })
      .bindTooltip(escapeHtml(`${name} · ${c.name}`)).on('click', () => highlight(c.id)).addTo(endpointLayer);
    L.marker(topLL, { icon: endpointIcon('finish', 20), keyboard: false, zIndexOffset: 500 })
      .bindTooltip(escapeHtml(`Ziel · ${c.name}`)).on('click', () => highlight(c.id)).addTo(endpointLayer);
  }
}

// Große Marken mit Ort/Pass und Höhe für die gewählte Auffahrt (Klick in Liste oder Karte)
function renderFocus() {
  if (focusLayer) focusLayer.remove();
  focusLayer = null;
  const c = focusedId && shownClimbs.get(focusedId);
  if (!map || !visible || !c) return;
  focusLayer = L.layerGroup().addTo(map);
  const end = c.line[c.line.length - 1];
  // weit herausgezoomt: nur die Symbole, ohne Beschriftung
  const withLabels = map.getZoom() >= 8;
  const startText = !withLabels ? '' : `START${c.approach ? ` · ${escapeHtml(c.approach)}` : ''} <b>${nf0.format(c.startEle)} m</b>`;
  const finishText = !withLabels ? '' : `ZIEL · ${escapeHtml(c.name)} <b>${nf0.format(c.topEle)} m</b>`;
  L.marker([c.line[0][0], c.line[0][1]], { icon: endpointIcon('start', 24, startText), zIndexOffset: 900 }).addTo(focusLayer);
  L.marker([end[0], end[1]], { icon: endpointIcon('finish', 30, finishText), zIndexOffset: 1000 }).addTo(focusLayer);
  lines.get(c.id)?.bringToFront();
}

function highlight(id) {
  for (const el of document.querySelectorAll('.dir-item.active')) el.classList.remove('active');
  document.querySelector(`.dir-item[data-id="${CSS.escape(id)}"]`)?.classList.add('active');
  focusedId = id;
  renderFocus();
  renderEndpoints();
}

function focusOnMap(id) {
  highlight(id);
  const line = lines.get(id);
  if (line && map) {
    map.fitBounds(line.getBounds(), { padding: [60, 60], maxZoom: 13 });
  }
}
