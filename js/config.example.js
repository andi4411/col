// VORLAGE für die Einstellungen mit dem API-Schlüssel.
// Diese Datei wird in Git gespeichert – hier steht KEIN echter Schlüssel.
// Die echte Datei heißt js/config.js (gleicher Aufbau) und wird von Git ignoriert.

export const CONFIG = {
  // Dein OpenRouteService-Schlüssel von https://account.heigit.org
  orsApiKey: 'HIER_DEINEN_SCHLUESSEL_EINTRAGEN',

  // Adressen der Dienste (nur ändern, wenn sich die Dienste ändern)
  orsBaseUrl: 'https://api.heigit.org/openrouteservice',
  geocodeBaseUrl: 'https://api.heigit.org/pelias/v1',
  overpassUrl: 'https://overpass-api.de/api/interpreter',

  // Wo die Karte beim Öffnen hinzeigt (München)
  mapStart: { lat: 48.137, lon: 11.575, zoom: 9 },
};
