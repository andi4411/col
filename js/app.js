// Hauptprogramm: verbindet Karte, Eingabefelder und Dienste.

import { loadConfig, saveBrowserKey, clearBrowserKey, testKey } from './loadConfig.js';
import {
  createMap, setStartMarker, showClimbs, showClimbSides, focusClimb, fitToClimbs, escapeHtml,
  showRoute, clearRoute, showHoverPoint, showRouteCollection, clearRouteCollection, hideRouteLayer,
} from './ui/map.js';
import * as storage from './storage/storage.js';
import { routeRecordFromPlan, planFromRecord } from './logic/savedRoute.js';
import { initLibrary, refreshLibrary, isFolderOpen, showOpenFolderOnMap } from './ui/library.js';
import { searchPlaces, placeNameAt } from './api/geocode.js';
import { findClimbs } from './logic/climbs.js';
import { findClimbSides, loadStartLists, hasKnownStarts } from './logic/climbSides.js';
import { planRoundTrip } from './logic/roundtrip.js';
import { renderRouteResult } from './ui/routeResult.js';
import { renderClimbCards } from './ui/climbCards.js';
import { renderRegionText } from './ui/regionTextView.js';
import { buildGpx, downloadGpx } from './logic/gpx.js';
import { CLIMB_DETECTION, BIKE_TYPES, DEFAULT_BIKE_TYPE } from './settings.js';
import { quaeldichUrl, QUAELDICH_ATTRIBUTION } from './api/quaeldich.js';
import { initDirectory, showDirectory, hideDirectory } from './ui/climbDirectory.js';
import { renderClimbList, climbName, formatKm } from './ui/climbList.js';

// Hier merkt sich die App, was der Nutzer eingegeben hat.
const state = {
  start: null,        // { lat, lon, name }
  bikeType: DEFAULT_BIKE_TYPE, // 'road' (Rennrad) oder 'gravel'
  distanceKm: null,   // Pflicht
  timeHours: null,    // optional
  climbs: [],         // gefundene Anstiege
  selected: new Set(),// IDs der angehakten Anstiege
  // Weitere Auffahrten je Anstieg: id → { original, sides, chosen, loading, error, message }
  sides: new Map(),
  openSidesId: null,  // Anstieg, dessen Auffahrten gerade aufgeklappt sind
  minRank: 0,         // Kategorie-Filter (0 = alle)
  searching: false,
  planning: false,
  // Route, die gerade unter der Karte angezeigt wird (frisch geplant oder gespeichert):
  // { plan, start, wish{distanceKm,timeHours}, name, routeId (null = noch nicht gespeichert) }
  current: null,
  tab: 'plan',        // aktiver Reiter: plan | routes | folders
  // Bisher geplante Varianten für dieselbe Auswahl (für „Andere Route“):
  // { key, variant, routes: [coordinates, …] }
  planHistory: null,
};

// Kurzschreibweise, um Elemente der Seite zu finden
const $ = (id) => document.getElementById(id);

const { config, hasKey, keySource } = await loadConfig();
const map = createMap('map', config.mapStart);
// Quellenangabe, die die quäldich-Lizenz (ODbL) verlangt
map.attributionControl.addAttribution(QUAELDICH_ATTRIBUTION);

showKeyWarning();
setupPlaceSearch();
setupMapClick();
setupForm();
setupClimbSection();
setupBikeChoice();
setupTabs();
initDirectory(map);
// feste Startorte laden: nur Anstiege mit Eintrag bekommen den Knopf „Andere Auffahrten“
loadStartLists().then(() => { if (state.climbs?.length) refreshClimbs(); });
initLibrary({
  openRoute: openSavedRoute,
  showFolderMap: (entries) => {
    if (state.tab !== 'folders') return; // Ordnerkarte nur im Reiter "Ordner"
    hideCurrentRoute();
    showClimbs(map, [], new Set(), climbPopup);
    showRouteCollection(map, entries, async (routeId) => {
      const route = await storage.getRoute(routeId);
      if (route) openSavedRoute(route);
    });
  },
  hideFolderMap: () => {
    clearRouteCollection();
    if (state.tab === 'folders') showCurrentRoute();
  },
  currentRouteId: () => state.current?.routeId ?? null,
  routeDeleted: (id) => {
    if (state.current?.routeId === id) state.current.routeId = null; // bleibt sichtbar, gilt aber als ungespeichert
  },
  routeRenamed: (route) => {
    if (state.current?.routeId === route.id) {
      state.current.name = route.name;
      $('route-name').value = route.name;
    }
  },
});
refreshLibrary().catch((error) => {
  $('routes-empty').textContent = error.message;
});

// ---------- Reiter ----------
function setupTabs() {
  for (const tab of document.querySelectorAll('.tabs .tab')) {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  }
}

function switchTab(name) {
  if (state.tab === name) return;
  state.tab = name;
  for (const tab of document.querySelectorAll('.tabs .tab')) {
    tab.setAttribute('aria-selected', String(tab.dataset.tab === name));
  }
  $('tab-plan').hidden = name !== 'plan';
  $('tab-routes').hidden = name !== 'routes';
  $('tab-folders').hidden = name !== 'folders';
  $('tab-climbs').hidden = name !== 'climbs';

  // Reiter Anstiege: eigene Karte (alle Auffahrten des Verzeichnisses), Planungs-Inhalte ausblenden
  if (name === 'climbs') {
    clearRouteCollection();
    hideCurrentRoute();
    showClimbs(map, [], new Set(), climbPopup);
    showDirectory();
    return;
  }
  hideDirectory();

  if (name === 'folders' && isFolderOpen()) {
    showOpenFolderOnMap();
    return;
  }
  clearRouteCollection();
  refreshClimbs();     // Suchergebnis wieder auf die Karte …
  showCurrentRoute();  // … und die aktuelle Route (zeigt bei gespeicherten Routen deren Anstiege)
}

// ---------- Schlüssel (online: jeder Nutzer trägt seinen eigenen ein, er bleibt in seinem Browser) ----------
// Auf dem eigenen Rechner steht er in js/config.js – dann gibt es weder Kasten noch Knopf.
function showKeyWarning() {
  const box = $('key-warning');
  const openBtn = $('key-open');
  if (keySource === 'file' || keySource === 'shared') return; // Schlüssel ist schon da (config.js bzw. sharedKey.js)
  openBtn.hidden = false;
  openBtn.textContent = hasKey ? 'Schlüssel' : 'Schlüssel fehlt';
  openBtn.classList.toggle('missing', !hasKey);
  $('key-stored').hidden = !hasKey;
  let dismissed = false;
  try { dismissed = sessionStorage.getItem('col-key-later') === '1'; } catch { /* egal */ }
  box.hidden = hasKey || dismissed;

  openBtn.addEventListener('click', () => { box.hidden = !box.hidden; if (!box.hidden) $('key-input').focus(); });
  $('key-close').addEventListener('click', () => {
    box.hidden = true;
    try { sessionStorage.setItem('col-key-later', '1'); } catch { /* egal */ }
  });
  $('key-remove').addEventListener('click', () => {
    if (!window.confirm('Den Schlüssel aus diesem Browser löschen? Routen und Häkchen bleiben erhalten.')) return;
    clearBrowserKey();
    location.reload();
  });
  $('key-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const key = $('key-input').value.trim();
    const msg = $('key-message');
    if (key.length < 20) {
      msg.textContent = 'Das sieht nicht nach einem vollständigen Schlüssel aus.';
      msg.className = 'form-message error';
      return;
    }
    msg.textContent = 'Prüfe den Schlüssel …';
    msg.className = 'form-message';
    const problem = await testKey(key);
    if (problem) {
      msg.textContent = problem;
      msg.className = 'form-message error';
      return;
    }
    try {
      saveBrowserKey(key);
    } catch {
      msg.textContent = 'Der Browser erlaubt kein Speichern (privates Fenster?).';
      msg.className = 'form-message error';
      return;
    }
    msg.textContent = 'Schlüssel funktioniert und ist gespeichert. Seite wird neu geladen …';
    msg.className = 'form-message ok';
    setTimeout(() => location.reload(), 800);
  });
}

// ---------- Startort über Suchfeld ----------
function setupPlaceSearch() {
  const input = $('place-input');
  const button = $('place-search-btn');
  const list = $('search-results');

  async function runSearch() {
    const text = input.value.trim();
    if (text.length < 2) return;

    if (!hasKey) {
      showResultsInfo('Für die Suche wird der API-Schlüssel benötigt (oben rechts auf „Schlüssel fehlt“ klicken).');
      return;
    }

    showResultsInfo('Suche läuft …');
    try {
      const places = await searchPlaces(config, text);
      if (places.length === 0) {
        showResultsInfo('Nichts gefunden. Anderen Namen probieren oder auf die Karte klicken.');
        return;
      }
      list.innerHTML = '';
      for (const place of places) {
        const item = document.createElement('li');
        item.textContent = place.name;
        item.addEventListener('click', () => {
          chooseStart(place.lat, place.lon, place.name);
          map.setView([place.lat, place.lon], 11);
          list.hidden = true;
        });
        list.appendChild(item);
      }
      list.hidden = false;
    } catch (error) {
      showResultsInfo(error.message);
    }
  }

  function showResultsInfo(message) {
    list.innerHTML = '';
    const item = document.createElement('li');
    item.className = 'info';
    item.textContent = message;
    list.appendChild(item);
    list.hidden = false;
  }

  button.addEventListener('click', runSearch);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault(); // nicht das ganze Formular abschicken
      runSearch();
    }
  });
}

// ---------- Startort über Klick auf die Karte ----------
function setupMapClick() {
  map.on('click', async (event) => {
    const lat = round(event.latlng.lat, 5);
    const lon = round(event.latlng.lng, 5);
    const coordText = `${lat}, ${lon}`;
    chooseStart(lat, lon, coordText);

    // Wenn ein Schlüssel da ist, fragen wir nach dem Ortsnamen.
    if (hasKey) {
      try {
        const name = await placeNameAt(config, lat, lon);
        // Nur übernehmen, wenn der Nutzer inzwischen nicht woanders geklickt hat
        if (name && state.start && state.start.lat === lat && state.start.lon === lon) {
          chooseStart(lat, lon, name);
        }
      } catch {
        // Kein Problem: dann bleibt es bei den Koordinaten.
      }
    }
  });
}

function chooseStart(lat, lon, name) {
  state.start = { lat, lon, name };
  setStartMarker(map, lat, lon, name);
  const display = $('start-display');
  display.textContent = `Start: ${name}`;
  display.classList.add('chosen');
  setMessage('', '');

  // Neuer Startort → alte Anstiege passen nicht mehr
  resetClimbSearch();
}

// Verwirft gefundene Anstiege und geplante Route (nach Wechsel von Startort oder Radtyp)
function resetClimbSearch() {
  if (state.climbs.length > 0 && !state.searching) {
    state.climbs = [];
    state.selected.clear();
    state.sides.clear();
    state.openSidesId = null;
    $('climb-section').hidden = true;
    showClimbs(map, [], state.selected, climbPopup);
    if (state.current && !state.current.opened) hideRoute();
  }
}

// ---------- Radtyp (Rennrad / Gravel) ----------
function setupBikeChoice() {
  for (const radio of document.querySelectorAll('input[name="bike-type"]')) {
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      state.bikeType = radio.value;
      const hadClimbs = state.climbs.length > 0;
      resetClimbSearch();
      if (hadClimbs) setMessage(`Radtyp ${BIKE_TYPES[state.bikeType].label} gewählt – bitte Anstiege neu suchen.`, '');
    });
  }
}

// ---------- Formular prüfen ----------
function setupForm() {
  $('plan-form').addEventListener('submit', (event) => {
    event.preventDefault();

    const distanceInput = $('distance-input');
    const timeInput = $('time-input');
    distanceInput.classList.remove('invalid');
    timeInput.classList.remove('invalid');

    if (!state.start) {
      setMessage('Bitte zuerst einen Startort wählen (Suche oder Klick auf die Karte).', 'error');
      return;
    }

    const distance = Number(distanceInput.value);
    if (!distanceInput.value || !(distance >= 1 && distance <= 400)) {
      distanceInput.classList.add('invalid');
      setMessage('Bitte eine Distanz zwischen 1 und 400 km eingeben.', 'error');
      distanceInput.focus();
      return;
    }

    let time = null;
    if (timeInput.value !== '') {
      time = Number(timeInput.value);
      if (!(time >= 0.5 && time <= 24)) {
        timeInput.classList.add('invalid');
        setMessage('Die Zeit muss zwischen 0,5 und 24 Stunden liegen – oder leer bleiben.', 'error');
        timeInput.focus();
        return;
      }
    }

    state.distanceKm = distance;
    state.timeHours = time;

    if (!hasKey) {
      setMessage('Für die Anstiegssuche wird der API-Schlüssel benötigt (oben rechts auf „Schlüssel fehlt“ klicken).', 'error');
      return;
    }
    runClimbSearch();
  });
}

// ---------- Anstiege suchen ----------
async function runClimbSearch() {
  if (state.searching) return;
  state.searching = true;
  const button = $('search-climbs-btn');
  button.disabled = true;
  button.textContent = 'Suche läuft …';
  // Radtyp während der Suche nicht umschaltbar (Ergebnis gehört zu genau einem Radtyp)
  const bikeRadios = document.querySelectorAll('input[name="bike-type"]');
  bikeRadios.forEach((r) => { r.disabled = true; });
  const searchBike = state.bikeType;

  try {
    const result = await findClimbs(config, state.start, state.distanceKm, searchBike, (text) => setMessage(text, ''));
    state.climbs = result.climbs;
    state.sides.clear(); // andere Auffahrten gehören zum alten Suchergebnis
    state.openSidesId = null;
    state.searchBikeType = searchBike; // die Rundtour wird mit demselben Radtyp geplant
    // Auswahl behalten, soweit die Anstiege noch dabei sind
    const ids = new Set(result.climbs.map((c) => c.id));
    state.selected = new Set([...state.selected].filter((id) => ids.has(id)));
    // Pässe mit festen Startorten (Dateien) gleich ganz messen: alle Auffahrten ab den Startorten, in der
    // Liste steht die ganze Auffahrt statt des abgeschnittenen Stücks aus der Suche (Wunsch des Nutzers,
    // 15.12.2026: Hahntennjoch erschien als Kat. 3 mit 3,3 km, ganz ab Imst ist es HC mit 13,9 km).
    await measureKnownSides((text) => setMessage(text, ''));

    $('climb-summary').textContent = summaryText(result);
    $('climb-section').hidden = false;
    setMessage(`${result.climbs.length} Anstiege gefunden.`, 'ok');
    refreshClimbs();
    fitToClimbs(map, state.start, result.climbs);
  } catch (error) {
    setMessage(error.message, 'error');
  } finally {
    state.searching = false;
    bikeRadios.forEach((r) => { r.disabled = false; });
    button.disabled = false;
    button.textContent = 'Anstiege suchen';
  }
}

function summaryText(result) {
  const { osm, quaeldich, both } = result.sourceCounts;
  const bike = BIKE_TYPES[state.searchBikeType] || BIKE_TYPES[DEFAULT_BIKE_TYPE];
  const parts = [`${bike.label}${bike.pavedOnly ? ' (nur Asphalt)' : ' (Schotter erlaubt)'}`];
  parts.push(result.usedOsm
    ? `Umkreis ${Math.round(result.radiusKm)} km: ${result.totalFound} Pässe (quäldich ${quaeldich}, OpenStreetMap ${osm}, davon in beiden ${both})`
    : `Umkreis ${Math.round(result.radiusKm)} km: ${result.totalFound} Pässe aus dem quäldich-Pässelexikon`);
  if (result.evaluated < result.totalFound) parts.push(`die ${result.evaluated} nächsten ausgewertet`);
  const { tooFar, noRoute, tooSmall, notOnRoad, unpaved } = result.skipped;
  if (notOnRoad) parts.push(`${notOnRoad} nicht mit dem Fahrrad erreichbar`);
  if (unpaved) parts.push(`${unpaved} nicht asphaltiert (Schotter, Erde o. Ä. laut OpenStreetMap)`);
  if (tooSmall) parts.push(`${tooSmall} ohne nennenswerten Anstieg von deiner Seite`);
  if (tooFar) parts.push(`${tooFar} zu weit für ${state.distanceKm} km`);
  if (noRoute) parts.push(`${noRoute} ohne Radroute`);
  return [...result.warnings, parts.join(' · ') + '.'].join(' ')
    + ` Anstiegswerte: selbst berechnet aus Höhendaten von OpenRouteService (geglättet); „max.“ = steilster Abschnitt von ${CLIMB_DETECTION.maxGradientWindowM} m.`;
}

function setupClimbSection() {
  $('category-filter').addEventListener('change', (event) => {
    state.minRank = Number(event.target.value);
    refreshClimbs();
  });
  $('plan-route-btn').addEventListener('click', runRoutePlanning);
  $('route-close-btn').addEventListener('click', hideRoute);
  $('gpx-download-btn').addEventListener('click', downloadCurrentGpx);
  $('route-save-btn').addEventListener('click', saveCurrentRoute);
  $('route-name').addEventListener('input', () => {
    if (state.current) state.current.name = $('route-name').value;
  });
}

// ---------- Angezeigte Route (geplant oder gespeichert) ----------
function defaultRouteName(plan, start) {
  const place = (start?.name || 'Rundtour').split(',')[0].trim();
  const names = plan.climbs.filter((c) => !c.missing && c.name).map((c) => c.name);
  return names.length ? `${place} – ${names.join(', ')}` : `${place} Rundtour`;
}

// Zeichnet den Ergebnisbereich unter der Karte für state.current neu
function renderCurrentRoute() {
  const { plan, start, wish, name, routeId } = state.current;
  $('route-panel').hidden = false; // vorher einblenden, damit das Profil die echte Breite kennt
  renderRouteResult(
    { kpis: $('route-kpis'), notes: $('route-notes'), profile: $('route-profile'), source: $('route-source') },
    plan,
    wish,
    (point) => showHoverPoint(map, point),
    (start?.name || '').split(',')[0].trim(),
  );
  $('route-title').textContent = routeId ? name : 'Deine Rundtour';
  $('route-name').value = name;
  setSaveMessage('', '');
  renderClimbCards($('route-climb-cards'), plan.climbs, plan.profile);
  renderRegionText($('route-region'), start, plan); // lädt im Hintergrund
  showCurrentRoute();
  $('route-panel').scrollTop = 0;
}

// Blendet die aktuelle Route (wieder) ein – Bereich unter der Karte + Linie auf der Karte
function showCurrentRoute() {
  if (!state.current) return;
  $('route-panel').hidden = false;
  map.invalidateSize(); // Karte ist kleiner geworden
  showRoute(map, state.current.plan.coordinates);
  if (state.current.opened) {
    // Gespeicherte Route: ihre eigenen Anstiege auf der Karte zeigen
    const ridden = state.current.plan.climbs.filter((c) => !c.missing && c.line);
    showClimbs(map, ridden, new Set(ridden.map((c) => c.id)), climbPopup);
  }
}

// Blendet die Route aus, ohne sie zu vergessen (z. B. während der Ordner-Übersicht)
function hideCurrentRoute() {
  hideRouteLayer(map);
  $('route-panel').hidden = true;
  map.invalidateSize();
}

// Öffnet eine gespeicherte Route aus "Meine Routen" oder einem Ordner
function openSavedRoute(route) {
  clearRouteCollection();
  const plan = planFromRecord(route);
  state.current = {
    plan,
    start: route.start,
    wish: { distanceKm: route.wishDistanceKm, timeHours: route.wishTime },
    name: route.name,
    routeId: route.id,
    opened: true,
  };
  setStartMarker(map, route.start.lat, route.start.lon, route.start.name);
  renderCurrentRoute();
  refreshLibrary(); // markiert die geöffnete Route in der Liste
  $('route-panel').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function saveCurrentRoute() {
  if (!state.current) return;
  const current = state.current;
  const name = $('route-name').value.trim() || defaultRouteName(current.plan, current.start);
  $('route-name').value = name;
  current.name = name;
  const button = $('route-save-btn');
  button.disabled = true;
  try {
    let saved;
    if (current.routeId && await storage.getRoute(current.routeId)) {
      saved = await storage.renameRoute(current.routeId, name); // Route selbst bleibt gleich
    } else {
      saved = await storage.saveRoute(routeRecordFromPlan(current.plan, {
        name,
        start: current.start,
        wishDistanceKm: current.wish.distanceKm,
        wishTime: current.wish.timeHours,
      }));
      current.routeId = saved.id;
    }
    $('route-title').textContent = saved.name;
    setSaveMessage(`Gespeichert unter „${saved.name}“ – zu finden im Reiter „Meine Routen“.`, 'ok');
    await refreshLibrary();
  } catch (error) {
    setSaveMessage(`Speichern fehlgeschlagen: ${error.message}`, 'error');
  } finally {
    button.disabled = false;
  }
}

function setSaveMessage(text, kind) {
  $('route-save-message').textContent = text;
  $('route-save-message').className = `form-message ${kind}`;
}

// ---------- GPX herunterladen ----------
function downloadCurrentGpx() {
  if (!state.current) return;
  const { plan, start } = state.current;
  const nameInput = $('route-name');
  const name = nameInput.value.trim() || defaultRouteName(plan, start);
  nameInput.value = name;
  const km = (plan.distanceM / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 });
  const gpx = buildGpx({
    name,
    coordinates: plan.coordinates,
    climbs: plan.climbs,
    description: `${km} km, ${plan.ascentM} Hm – geplant mit COL (Route: OpenRouteService)`,
  });
  downloadGpx(gpx, name);
}

// ---------- Rundtour planen ----------
// Gleiche Eingaben (Start, Distanz, Radtyp, Auswahl) → erneuter Klick = andere Variante
function planningKey() {
  if (!state.start) return null;
  return JSON.stringify([state.start.lat, state.start.lon, state.distanceKm, state.searchBikeType, [...state.selected].sort().map((id) => `${id}#${state.sides.get(id)?.chosen || 0}`)]);
}

async function runRoutePlanning() {
  if (state.planning) return;
  // Ohne angehakte Anstiege: Runde ohne Anstiege (flache Etappe)
  const chosen = state.climbs.filter((c) => state.selected.has(c.id));

  const key = planningKey();
  const again = state.planHistory?.key === key;
  const variant = again ? state.planHistory.variant + 1 : 0;
  const previousRoutes = again ? state.planHistory.routes : [];

  state.planning = true;
  const button = $('plan-route-btn');
  button.disabled = true;
  const message = $('plan-message');
  const progress = (text) => { message.textContent = text; message.className = 'form-message'; };

  try {
    const plan = await planRoundTrip(config, state.start, chosen, state.distanceKm, state.searchBikeType, progress,
      { variant, previousRoutes });
    // Merken, damit der nächste Klick eine andere Variante sucht (die letzten 6 Routen)
    state.planHistory = { key, variant, routes: [...previousRoutes, plan.coordinates].slice(-6) };
    state.current = {
      plan,
      start: { ...state.start },
      wish: { distanceKm: state.distanceKm, timeHours: state.timeHours },
      name: defaultRouteName(plan, state.start),
      routeId: null, // neu, noch nicht gespeichert
      opened: false,
    };
    refreshClimbs(); // Suchergebnis-Anstiege wieder auf der Karte (falls zuvor eine gespeicherte Route offen war)
    renderCurrentRoute();
    refreshLibrary();
    const kmText = (plan.distanceM / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 });
    message.textContent = variant > 0
      ? `Variante ${variant + 1} berechnet: ${kmText} km. Noch ein Klick = noch eine andere Route.`
      : `Rundtour berechnet: ${kmText} km. Gefällt sie dir nicht? Noch ein Klick = andere Route.`;
    message.className = 'form-message ok';
    $('route-panel').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (error) {
    message.textContent = `Route konnte nicht berechnet werden: ${error.message}`;
    message.className = 'form-message error';
  } finally {
    state.planning = false;
    button.disabled = false;
    updatePlanButton();
  }
}

// Beschriftung: erster Klick „Route planen …“, danach „Andere Route vorschlagen“
function updatePlanButton() {
  const count = state.selected.size;
  const button = $('plan-route-btn');
  if (state.planHistory && state.planHistory.key === planningKey()) {
    button.textContent = 'Andere Route vorschlagen';
  } else if (count === 0) {
    button.textContent = 'Route ohne Anstiege planen';
  } else {
    button.textContent = `Route planen (${count} Anstieg${count === 1 ? '' : 'e'})`;
  }
}

// "schließen": Route ausblenden und vergessen
function hideRoute() {
  const wasOpened = state.current?.opened;
  state.current = null;
  clearRoute(map);
  $('route-panel').hidden = true;
  map.invalidateSize();
  if (wasOpened) refreshClimbs(); // statt der Anstiege der gespeicherten Route wieder das Suchergebnis
  refreshLibrary();
}

// Liste und Karte neu zeichnen (nach Suche oder Filter)
let visibleClimbs = [];
function refreshClimbs() {
  visibleClimbs = renderClimbList($('climb-list'), state.climbs, state.minRank, state.selected, {
    onToggle: (climb, checked) => toggleClimb(climb, checked),
    onFocus: (climb) => focusClimb(map, climb),
    sidesFor: (climb) => {
      const entry = state.sides.get(climb.id);
      return entry ? { ...entry, open: state.openSidesId === climb.id } : null;
    },
    canShowSides: (climb) => hasKnownStarts(climb),
    onSides: (climb) => toggleSides(climb),
    onPickSide: (climb, index) => pickSide(climb, index),
  });
  refreshSelection();
}

// ---------- Weitere Auffahrten eines Anstiegs ----------
// Nach der Suche: für jeden Anstieg mit festen Startorten die Auffahrten berechnen (Zwischenspeicher hilft
// bei der nächsten Suche). Fehler bei einem Pass → dieser bleibt wie aus der Suche, die anderen gehen weiter.
async function measureKnownSides(onProgress) {
  await loadStartLists();
  const todo = state.climbs.filter((c) => hasKnownStarts(c));
  for (let i = 0; i < todo.length; i++) {
    const climb = todo[i];
    const label = `Miss ganze Auffahrten (${i + 1} von ${todo.length}): ${climbName(climb)}`;
    const entry = { original: climb, sides: null, chosen: 0, loading: true, error: null, message: label };
    state.sides.set(climb.id, entry);
    try {
      entry.sides = await findClimbSides(config, climb, state.searchBikeType, (text) => onProgress(`${label} – ${text}`));
      if (entry.sides.length === 0) throw new Error('keine Auffahrt');
      // „deine Anfahrt“ (ggf. schon als ganze Auffahrt); liegt dein Start am Berg, die vollständigste
      entry.chosen = entry.sides.findIndex((s) => s.isSearchSide);
      if (entry.chosen < 0) entry.chosen = 0;
      const pos = state.climbs.findIndex((c) => c.id === climb.id);
      if (pos >= 0) state.climbs[pos] = entry.sides[entry.chosen];
    } catch (error) {
      if (error.status === 401 || error.status === 403) throw error;
      state.sides.delete(climb.id); // bleibt wie aus der Suche, Knopf rechnet bei Bedarf neu
      continue;
    } finally {
      entry.loading = false;
    }
  }
}

// Aufklappen: Auffahrten berechnen (einmal, dann aus dem Zwischenspeicher) und auf der Karte
// nur diesen Anstieg zeigen – jede Auffahrt in ihrer Farbe. Zuklappen: wieder alle Anstiege.
async function toggleSides(climb) {
  if (state.openSidesId === climb.id) {
    state.openSidesId = null;
    refreshClimbs();
    return;
  }
  state.openSidesId = climb.id;
  let entry = state.sides.get(climb.id);
  // noch nie berechnet oder letztes Mal fehlgeschlagen → (neu) berechnen
  const mustLoad = !entry || (entry.error && !entry.loading);
  if (mustLoad) {
    entry = { original: entry?.original || climb, sides: null, chosen: 0, loading: true, error: null, message: 'Suche Auffahrten …' };
    state.sides.set(climb.id, entry);
  }
  refreshClimbs();
  if (!mustLoad) return;

  try {
    entry.sides = await findClimbSides(config, entry.original, state.searchBikeType, (text) => {
      entry.message = `${text} (kann bis zu einer halben Minute dauern)`;
      if (state.openSidesId === climb.id) refreshClimbs();
    });
    // ausgewählt = „deine Anfahrt“ (fehlt, wenn dein Start schon am Berg liegt → keine ausgewählt)
    entry.chosen = entry.sides.findIndex((s) => s.isSearchSide);
    // „Deine Anfahrt“ war nur ein Teilstück → die Liste zeigt die ganze Auffahrt (Häkchen bleibt, wie es war)
    const own = entry.sides[entry.chosen];
    if (own?.extendsSearch) {
      const pos = state.climbs.findIndex((c) => c.id === climb.id);
      if (pos >= 0) state.climbs[pos] = own;
    }
  } catch (error) {
    entry.error = `Auffahrten konnten nicht berechnet werden: ${error.message} Zum erneuten Versuch zu- und wieder aufklappen.`;
  } finally {
    entry.loading = false;
  }
  if (state.sides.get(climb.id) === entry && state.openSidesId === climb.id) refreshClimbs();
}

// Auffahrt wählen: der Anstieg in der Liste übernimmt deren Werte (Fuß, Länge, Hm, Kategorie …).
// Die Routenplanung fährt den Anstieg dann von dieser Seite (Wegpunkt am Fuß).
function pickSide(climb, index) {
  const entry = state.sides.get(climb.id);
  if (!entry?.sides?.[index]) return;
  entry.chosen = index;
  const pos = state.climbs.findIndex((c) => c.id === climb.id);
  if (pos >= 0) state.climbs[pos] = entry.sides[index];
  state.selected.add(climb.id); // wer eine Auffahrt wählt, will den Anstieg fahren
  refreshClimbs();
}

// Nach einem Häkchen: nur Karte und Button aktualisieren (Liste bleibt stehen)
function refreshSelection() {
  const open = state.openSidesId ? state.sides.get(state.openSidesId) : null;
  if (open?.sides) {
    showClimbSides(map, open.sides, open.chosen, (i) => pickSide(open.original, i));
  } else {
    showClimbs(map, visibleClimbs, state.selected, climbPopup);
  }
  $('plan-route-btn').disabled = state.planning;
  updatePlanButton();
  $('plan-message').textContent = '';
}

function toggleClimb(climb, checked) {
  if (checked) state.selected.add(climb.id);
  else state.selected.delete(climb.id);
  refreshSelection();
}

function climbPopup(climb) {
  const nf1 = (x) => x.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `<strong>${climb.number}. ${escapeHtml(climbName(climb))}</strong> · ${climb.category.label}<br>`
    + `${formatKm(climb.lengthM)}, ${climb.gainM.toLocaleString('de-DE')} Hm<br>`
    + `Ø ${nf1(climb.avgGradient)} %, max. ${nf1(climb.maxGradient)} %<br>`
    + `${climb.startEle.toLocaleString('de-DE')} m → ${climb.topEle.toLocaleString('de-DE')} m`
    + (climb.quaeldichId
      ? `<br><a href="${quaeldichUrl(climb.quaeldichId)}" target="_blank" rel="noopener">auf quäldich.de ansehen ↗</a>`
      : '');
}

// ---------- kleine Helfer ----------
function setMessage(text, kind) {
  const message = $('form-message');
  message.textContent = text;
  message.className = `form-message ${kind}`;
}

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
