// Ortssuche über den Geocoding-Dienst von OpenRouteService (HeiGIT / Pelias).
// Alle Ergebnisse kommen direkt vom Dienst – hier wird nichts erfunden.

async function callGeocoder(config, path, params) {
  const url = new URL(`${config.geocodeBaseUrl}/${path}`);
  for (const [name, value] of Object.entries(params)) {
    url.searchParams.set(name, value);
  }
  // Der Schlüssel geht im Header mit, nicht in der Adresse.
  const response = await fetch(url, {
    headers: { Authorization: config.orsApiKey, Accept: 'application/json' },
  });
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error('Der API-Schlüssel wurde abgelehnt. Bitte oben über „Schlüssel“ prüfen.');
    }
    if (response.status === 429) {
      throw new Error('Zu viele Anfragen – bitte kurz warten und erneut versuchen.');
    }
    throw new Error(`Der Suchdienst antwortet mit Fehler ${response.status}.`);
  }
  return response.json();
}

// Wandelt die Antwort des Dienstes in eine einfache Liste um: { name, lat, lon }
function toPlaces(geojson) {
  return (geojson.features || []).map((feature) => ({
    name: feature.properties.label || feature.properties.name,
    lon: feature.geometry.coordinates[0],
    lat: feature.geometry.coordinates[1],
  }));
}

// Text → mögliche Orte. Optional focus {lat, lon}: Treffer in der Nähe dieses Punkts werden bevorzugt.
export async function searchPlaces(config, text, focus = null) {
  const params = { text, size: 6, lang: 'de' };
  if (focus) Object.assign(params, { 'focus.point.lat': focus.lat, 'focus.point.lon': focus.lon });
  const data = await callGeocoder(config, 'search', params);
  return toPlaces(data);
}

// Kartenpunkt → nächster Ort mit Land und Region (für das Anstiege-Verzeichnis).
// Ergebnis: { place, countryCode (z. B. 'ITA'), countryName, region, subRegion } oder null.
// Es werden nur Ortsebenen abgefragt (Ort/Gemeinde), keine Straßen oder Hausnummern.
export async function placeInfoAt(config, lat, lon) {
  const data = await callGeocoder(config, 'reverse', {
    'point.lat': lat,
    'point.lon': lon,
    size: 1,
    layers: 'locality,localadmin',
    'boundary.circle.radius': 30,
    lang: 'de',
  });
  const p = data.features?.[0]?.properties;
  if (!p) return null;
  const xy = data.features[0].geometry?.coordinates;
  return {
    lat: xy ? xy[1] : null,
    lon: xy ? xy[0] : null,
    place: p.locality || p.localadmin || p.name || null,
    countryCode: p.country_a || null,
    countryName: p.country || null,
    region: p.macroregion || p.region || null,
    subRegion: p.macroregion ? (p.region || null) : null,
  };
}

// Kartenpunkt → Name des nächsten Ortes (oder null, wenn der Dienst nichts kennt)
export async function placeNameAt(config, lat, lon) {
  const data = await callGeocoder(config, 'reverse', {
    'point.lat': lat,
    'point.lon': lon,
    size: 1,
    lang: 'de',
  });
  const places = toPlaces(data);
  return places.length > 0 ? places[0].name : null;
}
