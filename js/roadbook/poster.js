// Poster der Anstiege (poster.html?status=done&sort=gain&dir=desc …), geöffnet aus dem Reiter „Anstiege“.
// Zeigt genau die Auswahl, die dort gefiltert/sortiert wurde. PDF über den Druckdialog des Browsers
// (wie beim Roadbook, Entscheidung des Nutzers). Alle Zahlen aus data/anstiege.json, nur summiert.

import {
  loadDirectory, applyFilter, groupClimbs, totals, evaluateBadges, SORTS, DEFAULT_FILTER, COUNTRIES, folderDateText,
} from '../logic/climbDirectory.js';
import { listDoneClimbs, listClimbFolders } from '../storage/storage.js';
import { contourMountainSvg, ridgelineSvg, badgeSvg, checkSvg, flagSvg } from '../ui/contourArt.js';

const nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const $ = (id) => document.getElementById(id);

// Farben je Stil (Linien der Berge, „geschafft“, Hintergrund für das Kammlinien-Bild)
const STYLES = {
  night: { line: '#e8eef7', done: '#5fd38d', bg: '#10203a', open: '#8ea3c0' },
  paper: { line: '#172a45', done: '#2f9e5b', bg: '#fbf8f1', open: '#9aa6b5' },
  glow: { line: '#ffe3c7', done: '#ffd166', bg: '#2a1730', open: '#b98a8f' },
};
const PAGE_MM = { A4: [210, 297], A3: [297, 420], A2: [420, 594] };

function esc(text) {
  return String(text ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
}

// Filter aus der Adresse lesen
const params = new URLSearchParams(location.search);
const filter = { ...DEFAULT_FILTER };
for (const key of Object.keys(DEFAULT_FILTER)) if (params.has(key)) filter[key] = params.get(key);

const options = { style: 'night', size: 'A3', checks: true, badges: true, fit: true };
// Einpassen auf eine Seite: Kacheln mind. 20 mm breit; Höhe des Kammlinien-Bilds (Anteile)
const MIN_TILE_PX = (20 * 96) / 25.4;
const RIDGE_SHARES = [1, 0.6, 0.35];
let dir;
let done;
let list;
let folder = null; // gewählter Anstiege-Ordner (oder null)
// vom Nutzer geänderte Texte bleiben beim Umschalten erhalten
const texts = {};

try {
  dir = await loadDirectory();
  done = await listDoneClimbs();
  if (filter.folder) folder = (await listClimbFolders()).find((f) => f.id === filter.folder) || null;
  list = applyFilter(dir.climbs, filter, done, folder);
  // Bei „nur geschaffte“ sind Haken überflüssig
  if (filter.status === 'done') { options.checks = false; $('p-checks').checked = false; }
  setup();
  render();
  await document.fonts?.ready;
  $('p-print').disabled = false;
  $('p-print').textContent = 'Drucken / als PDF speichern';
} catch (error) {
  $('p-status').textContent = error.message;
}

function setup() {
  $('p-style').addEventListener('change', () => { options.style = $('p-style').value; render(); });
  $('p-size').addEventListener('change', () => { options.size = $('p-size').value; render(); });
  $('p-checks').addEventListener('change', () => { options.checks = $('p-checks').checked; render(); });
  $('p-badges').addEventListener('change', () => { options.badges = $('p-badges').checked; render(); });
  $('p-fit').addEventListener('change', () => { options.fit = $('p-fit').checked; render(); });
  $('p-print').addEventListener('click', () => window.print());
}

// Beschreibung der Auswahl in Worten (für den Untertitel)
function filterText() {
  const parts = [];
  if (filter.folder && !folder) parts.push('Ordner nicht gefunden – alle Anstiege');
  if (filter.status === 'done') parts.push('geschafft');
  if (filter.status === 'open') parts.push('noch offen');
  if (filter.country) parts.push(COUNTRIES[filter.country]?.name || filter.country);
  if (filter.region) parts.push(filter.region);
  if (filter.cat) parts.push(filter.cat === 'HC' ? 'Hors Catégorie' : filter.cat === 'none' ? 'ohne Kategorie' : `Kategorie ${filter.cat}`);
  if (filter.q) parts.push(`„${filter.q}“`);
  const sort = SORTS[filter.sort]?.label || 'Name';
  parts.push(`sortiert nach ${sort}${filter.sort === 'name' ? '' : filter.dir === 'desc' ? ' (absteigend)' : ' (aufsteigend)'}`);
  return parts.join(' · ');
}

function defaultTexts() {
  // Ordner: Ordnername als Titel, Zeitraum oben („wann habe ich die gemacht“)
  if (folder) return { kicker: folderDateText(folder) || 'COL · Ordner', title: folder.name };
  if (filter.status === 'done') return { kicker: 'Congrats!', title: 'Meine geschafften Pässe' };
  if (filter.status === 'open') return { kicker: 'Die Liste', title: 'Da will ich noch rauf' };
  return { kicker: 'COL · Pässe Europas', title: 'Meine Pässe-Challenge' };
}

function render() {
  const style = STYLES[options.style];
  document.body.className = `style-${options.style}`;
  const [wmm, hmm] = PAGE_MM[options.size];
  $('page-size').textContent = `@page { size: ${options.size} portrait; margin: 0; }`;
  const sheet = $('sheet');
  sheet.style.setProperty('--w', `${wmm}mm`);
  sheet.style.setProperty('--h', `${hmm}mm`);
  // Schriftgröße mit dem Format mitwachsen lassen (A3 = 1)
  sheet.style.setProperty('--k', String(wmm / 297));

  const t = totals(list);
  const doneInList = list.filter((c) => done.has(c.id));
  const doneTotals = totals(doneInList);
  // Haken nur sinnvoll, wenn geschaffte und offene gemischt sind
  const mixed = filter.status === 'all' && options.checks;
  const defaults = defaultTexts();
  const kicker = texts.kicker ?? defaults.kicker;
  const title = texts.title ?? defaults.title;
  const subtitle = texts.subtitle ?? `${list.length} Auffahrten · ${filterText()}`;
  const today = new Date().toLocaleDateString('de-DE');

  // Kacheln: Spaltenzahl nach Menge, damit möglichst alles auf eine Seite passt
  const n = list.length;
  const cols = n <= 4 ? 2 : n <= 9 ? 3 : n <= 16 ? 4 : n <= 30 ? 5 : n <= 48 ? 6 : n <= 70 ? 7 : n <= 100 ? 8 : 9;
  sheet.style.setProperty('--cols', String(cols));
  const maxGain = Math.max(1, ...list.map((c) => c.gainM));
  let number = 0;
  const tiles = groupClimbs(list, filter.group).map((group) => {
    const head = group.title
      ? `<div class="p-group">${group.country ? flagSvg(group.country, 14) : ''}${esc(group.title)}<span>${group.climbs.length}</span></div>`
      : '';
    return head + group.climbs.map((c) => {
      number += 1;
      const isDone = done.has(c.id);
      const color = mixed ? (isDone ? style.done : style.open) : style.line;
      const art = contourMountainSvg(c, {
        width: 160, height: 90, layers: 7, stroke: color, fillOpacity: 0.07, lineWidth: 1.6,
        heightShare: 0.35 + 0.65 * (c.gainM / maxGain),
      });
      return `<div class="p-tile${mixed && isDone ? ' done' : ''}${mixed && !isDone ? ' open' : ''}">
        <div class="p-tile-head"><span class="p-num">${number}</span>${mixed && isDone ? `<span class="p-check">${checkSvg(style.done, 18)}</span>` : ''}${mixed && !isDone ? '<span class="p-check-open"></span>' : ''}</div>
        <div class="p-art">${art}</div>
        <div class="p-name">${esc(c.name)}</div>
        <div class="p-from">${flagSvg(c.country, 9)} ${c.approach ? `ab ${esc(c.approach)}` : esc(c.regionName)}</div>
        <div class="p-facts"><b>${nf0.format(c.gainM)}</b> Hm · <b>${nf1.format(c.lengthM / 1000)}</b> km · Ø ${nf1.format(c.avgGradient)} %</div>
        <div class="p-cat" style="background:${c.category.color};color:${c.category.textColor}">${esc(c.category.label)} · ${nf0.format(c.topEle)} m</div>
      </div>`;
    }).join('');
  }).join('');

  // Gefilterte Auswahl (oder Ordner): Abzeichen nur aus den Auffahrten auf diesem Poster,
  // sonst stünden dort Abzeichen für Pässe, die gar nicht auf dem Poster sind.
  const filtered = list.length !== dir.climbs.length;
  const badges = evaluateBadges(filtered ? list : dir.climbs, done).filter((b) => b.tier >= 0).sort((a, b) => b.tier - a.tier);
  const badgeLabel = filtered ? 'Abzeichen mit diesen Pässen' : 'Abzeichen';
  const badgeRow = options.badges && badges.length
    ? `<section class="p-badges"><div class="p-label">${badgeLabel}</div><div class="p-badge-row">${badges.map((b) => `
        <div class="p-badge">${badgeSvg(b, { size: 64 })}<div>${esc(b.title)}</div><span>${esc(b.tierName)}</span></div>`).join('')}</div></section>`
    : '';

  // Gemischte Anzeige: Summen und höchster Punkt nur über die geschafften
  const highest = mixed ? doneTotals.highest : t.highest;
  const stats = [
    [nf0.format(t.count), 'Auffahrten'],
    ...(mixed ? [[`${doneInList.length}`, 'davon geschafft']] : []),
    [nf0.format(mixed ? doneTotals.gainM : t.gainM), mixed ? 'Hm geschafft' : 'Höhenmeter'],
    [nf1.format((mixed ? doneTotals.lengthM : t.lengthM) / 1000), mixed ? 'km bergauf geschafft' : 'km bergauf'],
    [highest ? nf0.format(highest.topEle) : '–', highest ? `m · ${highest.name}` : 'höchster Punkt'],
  ];

  sheet.innerHTML = `<div class="p-inner">
    <header class="p-header">
      <div class="p-kicker" contenteditable="true" spellcheck="false" data-text="kicker">${esc(kicker)}</div>
      <h1 class="p-title" contenteditable="true" spellcheck="false" data-text="title">${esc(title)}</h1>
      <div class="p-subtitle" contenteditable="true" spellcheck="false" data-text="subtitle">${esc(subtitle)}</div>
    </header>
    <div class="p-ridge">${list.length ? ridgelineSvg(list, {
      width: 1000, height: 330, background: style.bg, lineWidth: 1.8,
      stroke: (c) => (mixed ? (done.has(c.id) ? style.done : style.open) : style.line),
    }) : ''}</div>
    <section class="p-stats">${stats.map(([v, l]) => `<div><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('')}</section>
    ${badgeRow}
    <section class="p-tiles">${tiles || '<p>Keine Auffahrten in dieser Auswahl.</p>'}</section>
    <footer class="p-footer">
      <span>COL · ${today}</span>
      <span>Pässe: quaeldich.de (ODbL) · Strecken &amp; Höhen: OpenRouteService / © OpenStreetMap-Mitwirkende · Werte berechnet, Kategorie = Länge × Ø-Steigung</span>
    </footer></div>`;

  for (const el of sheet.querySelectorAll('[data-text]')) {
    el.addEventListener('input', () => { texts[el.dataset.text] = el.textContent; });
    el.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); el.blur(); } });
    // geänderter Titel kann umbrechen → neu einpassen
    el.addEventListener('blur', () => fitToPage(cols));
  }
  fitToPage(cols);
}

// „Auf eine Seite einpassen“: Blatt bekommt genau die Seitenhöhe. Passt der Inhalt nicht,
// der Reihe nach: Kammlinien-Bild oben flacher, Kacheln kleiner (mehr Spalten, aber mind. 2 cm breit);
// reicht das nicht, wird alles gleichmäßig verkleinert.
function fitToPage(baseCols) {
  const sheet = $('sheet');
  const inner = sheet.querySelector('.p-inner');
  if (!inner) return;
  inner.style.zoom = '';
  inner.style.width = '';
  inner.style.flex = '';
  inner.style.alignSelf = '';
  const ridge = sheet.querySelector('.p-ridge svg');
  ridge?.removeAttribute('preserveAspectRatio');
  if (ridge) ridge.style.height = '';
  sheet.style.setProperty('--cols', String(baseCols));
  sheet.classList.toggle('fit', options.fit);
  if (!options.fit) return;
  const overflow = () => inner.scrollHeight > innerSpace(sheet) + 0.5;
  if (!overflow()) return;
  const ridgeH = ridge ? ridge.getBoundingClientRect().height : 0;
  const setRidge = (share) => {
    if (!ridge) return;
    // nur flacher gestaucht (reine Gestaltung, Profile bleiben in derselben Reihenfolge/Form)
    ridge.setAttribute('preserveAspectRatio', share < 1 ? 'none' : 'xMidYMid meet');
    ridge.style.height = share < 1 ? `${ridgeH * share}px` : '';
  };
  const maxCols = Math.max(baseCols, Math.floor(inner.clientWidth / MIN_TILE_PX));
  for (let cols = baseCols; cols <= maxCols; cols++) {
    sheet.style.setProperty('--cols', String(cols));
    for (const share of RIDGE_SHARES) {
      setRidge(share);
      if (!overflow()) return;
    }
  }
  // Immer noch zu hoch → alles gleichmäßig verkleinern (zoom). Damit die ganze Breite genutzt
  // bleibt, wird der Inhalt um 1/zoom breiter gesetzt und bekommt entsprechend mehr Spalten.
  const width = inner.clientWidth;
  const sheetRect = sheet.getBoundingClientRect();
  const bottomLimit = sheetRect.bottom - parseFloat(getComputedStyle(sheet).paddingBottom) + 0.5;
  const fits = () => sheet.querySelector('.p-footer').getBoundingClientRect().bottom <= bottomLimit;
  inner.style.flex = 'none';
  const apply = (z) => {
    const w = width / z;
    inner.style.width = `${w}px`;
    inner.style.zoom = String(z);
    sheet.style.setProperty('--cols', String(Math.max(baseCols, Math.floor(w / MIN_TILE_PX))));
    return fits();
  };
  // größten Faktor suchen, bei dem noch alles passt (Intervall halbieren)
  let lo = 0.2;
  let hi = 1;
  for (let i = 0; i < 10; i++) {
    const mid = (lo + hi) / 2;
    if (apply(mid)) lo = mid; else hi = mid;
  }
  apply(lo);
}

// verfügbare Höhe im Blatt (ohne Innenabstand) in Pixeln
function innerSpace(sheet) {
  const cs = getComputedStyle(sheet);
  return sheet.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
}
