// Routing mit OpenRouteService (Fahrrad-Profil je nach Radtyp) inklusive Höhendaten.

import { CLIMB_SEARCH } from '../settings.js';

// Zähler der Routing-Anfragen (für die Bauseite auffahrten-bauen.html: Tageskontingent im Blick behalten)
export const orsUsage = { requests: 0 };

// Mindestabstand zwischen zwei Anfragen (Minutenlimit des kostenlosen Zugangs)
let lastRequestAt = 0;
async function waitForTurn() {
  const wait = lastRequestAt + CLIMB_SEARCH.delayBetweenRequestsMs - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastRequestAt = Date.now();
}

// Liefert die echte Route zwischen mehreren Punkten.
// points: Liste von { lat, lon, snapRadiusM? } – snapRadiusM: wie weit der Punkt
//   von einer Straße entfernt sein darf (-1 = beliebig weit, Standard 350 m)
// Ergebnis: { coordinates: [[lon, lat, höhe], …], distanceM,
//             extras: { surface: [[vonIndex, bisIndex, Code], …], waytype: […] } }
// orsProfile: z. B. 'cycling-road' (Rennrad) oder 'cycling-regular' (Gravel), siehe BIKE_TYPES
// options (optional):
//   roundTrip: { lengthM, points, seed } – OpenRouteService erzeugt selbst eine Rundtour ab dem
//     EINEN Punkt in points (Option round_trip; seed = Zufallszahl für die Variante)
//   avoidPolygons: GeoJSON-(Multi)Polygon – Gebiete, durch die die Route NICHT führen soll
export async function routeWithElevation(config, points, orsProfile = 'cycling-road', { roundTrip = null, avoidPolygons = null } = {}) {
  await waitForTurn();
  orsUsage.requests++;
  const body = {
    coordinates: points.map((p) => [p.lon, p.lat]),
    elevation: true,
    instructions: false,
    extra_info: ['surface', 'waytype'], // Belag + Wegart je Abschnitt (aus OpenStreetMap)
  };
  if (roundTrip || avoidPolygons) body.options = {};
  if (roundTrip) {
    body.options.round_trip = { length: Math.round(roundTrip.lengthM), points: roundTrip.points, seed: roundTrip.seed };
  }
  if (avoidPolygons) body.options.avoid_polygons = avoidPolygons;
  if (points.some((p) => p.snapRadiusM !== undefined)) {
    body.radiuses = points.map((p) => p.snapRadiusM ?? 350);
  }
  const response = await fetch(`${config.orsBaseUrl}/v2/directions/${orsProfile}/geojson`, {
    method: 'POST',
    headers: {
      Authorization: config.orsApiKey,
      'Content-Type': 'application/json',
      Accept: 'application/geo+json, application/json',
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    let detail = '';
    try {
      const body = await response.json();
      const err = body.error;
      detail = typeof err === 'string' ? err : (err?.message || (err ? JSON.stringify(err) : ''));
    } catch { /* keine lesbare Fehlermeldung */ }
    const error = new Error(describeError(response.status, detail));
    error.status = response.status;
    throw error;
  }

  const data = await response.json();
  const feature = data.features?.[0];
  if (!feature) throw new Error('Der Routing-Dienst hat keine Route geliefert.');
  return {
    coordinates: feature.geometry.coordinates,
    distanceM: feature.properties.summary.distance,
    // Index in coordinates, an dem jeder Wegpunkt erreicht wird
    wayPoints: feature.properties.way_points || null,
    extras: {
      surface: feature.properties.extras?.surface?.values || null,
      waytype: feature.properties.extras?.waytype?.values || null,
    },
  };
}

function describeError(status, detail) {
  if (status === 401 || status === 403) return 'Der API-Schlüssel wurde abgelehnt. Bitte oben über „Schlüssel“ prüfen.';
  if (status === 429) return 'Das Tageskontingent bzw. Minutenlimit von OpenRouteService ist erreicht. Bitte später erneut versuchen.';
  if (status === 404) return `Keine Route gefunden${detail ? ` (${detail})` : ''}.`;
  return `Routing-Fehler ${status}${detail ? `: ${detail}` : ''}.`;
}
