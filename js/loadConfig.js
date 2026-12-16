// Lädt die Einstellungen aus js/config.js.
// Fehlt die Datei (z. B. nach frischem Herunterladen), nehmen wir die Vorlage
// und merken uns, dass noch kein Schlüssel da ist.

import { SHARED_ORS_KEY } from './sharedKey.js';

const PLACEHOLDER = 'HIER_DEINEN_SCHLUESSEL_EINTRAGEN';

// Standardwerte, falls sie in config.js (noch) nicht stehen
const DEFAULTS = {
  orsBaseUrl: 'https://api.heigit.org/openrouteservice',
  geocodeBaseUrl: 'https://api.heigit.org/pelias/v1',
  // Mehrere Overpass-Server: ist einer überlastet, wird der nächste probiert.
  // (Liste der öffentlichen Server: https://wiki.openstreetmap.org/wiki/Overpass_API)
  overpassUrls: [
    'https://overpass-api.de/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  ],
  mapStart: { lat: 48.137, lon: 11.575, zoom: 9 },
};

export async function loadConfig() {
  let fileConfig;
  let fileMissing = false;
  try {
    ({ CONFIG: fileConfig } = await import('./config.js'));
  } catch {
    ({ CONFIG: fileConfig } = await import('./config.example.js'));
    fileMissing = true;
  }
  const config = { ...DEFAULTS, ...fileConfig };
  // Ein einzelner Overpass-Server aus config.js kommt an die erste Stelle
  if (fileConfig.overpassUrl && !fileConfig.overpassUrls) {
    config.overpassUrls = [fileConfig.overpassUrl, ...DEFAULTS.overpassUrls.filter((u) => u !== fileConfig.overpassUrl)];
  }
  // Reihenfolge: config.js (eigener Rechner) → gemeinsamer Schlüssel aus sharedKey.js (online, Entscheidung
  // des Nutzers 16.12.2026) → im Browser gespeicherter eigener Schlüssel (nur noch, falls sharedKey.js leer ist).
  let key = (config.orsApiKey || '').trim();
  let keySource = key !== '' && key !== PLACEHOLDER ? 'file' : null;
  const shared = (SHARED_ORS_KEY || '').trim();
  if (!keySource && shared) {
    config.orsApiKey = shared;
    key = shared;
    keySource = 'shared';
  }
  if (!keySource) {
    const stored = readBrowserKey();
    if (stored) {
      config.orsApiKey = stored;
      key = stored;
      keySource = 'browser';
    }
  }
  return { config, hasKey: Boolean(keySource), fileMissing, keySource };
}

const BROWSER_KEY = 'col-ors-key';

export function readBrowserKey() {
  try { return (localStorage.getItem(BROWSER_KEY) || '').trim(); } catch { return ''; }
}

export function saveBrowserKey(key) {
  localStorage.setItem(BROWSER_KEY, key.trim());
}

export function clearBrowserKey() {
  try { localStorage.removeItem(BROWSER_KEY); } catch { /* egal */ }
}

// Prüft einen Schlüssel mit einer kleinen Ortssuche. Liefert null (in Ordnung) oder einen Fehlertext.
export async function testKey(key) {
  const url = new URL(`${DEFAULTS.geocodeBaseUrl}/search`);
  url.searchParams.set('text', 'Innsbruck');
  url.searchParams.set('size', '1');
  try {
    const response = await fetch(url, { headers: { Authorization: key.trim(), Accept: 'application/json' } });
    if (response.ok) return null;
    if (response.status === 401 || response.status === 403) return 'Der Schlüssel wurde abgelehnt. Bitte genau so kopieren, wie er bei HeiGIT angezeigt wird.';
    return `Der Dienst antwortet mit Fehler ${response.status}. Später noch einmal versuchen.`;
  } catch {
    return 'Keine Verbindung zum Dienst. Internetverbindung prüfen.';
  }
}
