// Alles rund um die Karte (Leaflet + OpenStreetMap).
// L ist die Leaflet-Bibliothek, die in index.html geladen wird.

// Farben der Route auf der Karte (an einer Stelle, damit das Design sie ändern kann)
export const MAP_STYLE = { route: '#2a5590', routeOutline: '#ffffff', hoverFill: '#172a45' };

export function createMap(elementId, start) {
  const map = L.map(elementId).setView([start.lat, start.lon], start.zoom);

  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>-Mitwirkende',
  }).addTo(map);

  L.control.scale({ imperial: false }).addTo(map);
  return map;
}

// Setzt (oder verschiebt) die Startfahne auf der Karte
let startMarker = null;
export function setStartMarker(map, lat, lon, label) {
  if (startMarker) {
    startMarker.setLatLng([lat, lon]);
  } else {
    startMarker = L.marker([lat, lon], { title: 'Start' }).addTo(map);
  }
  startMarker.bindPopup(`<strong>Start</strong><br>${escapeHtml(label)}`);
}

// ----- Anstiege auf der Karte: Linie des Anstiegs + nummerierter Punkt an der Passhöhe -----
let climbLayer = null;
const climbMarkers = new Map(); // id → { marker, line }

// climbs: anzuzeigende Anstiege, selected: Set ausgewählter IDs, popupHtml(climb): Text fürs Popup
export function showClimbs(map, climbs, selected, popupHtml, onMarkerClick) {
  if (climbLayer) climbLayer.remove();
  climbMarkers.clear();
  climbLayer = L.layerGroup().addTo(map);

  for (const climb of climbs) {
    const isSelected = selected.has(climb.id);
    const line = L.polyline(climb.line.map(([lat, lon]) => [lat, lon]), {
      color: climb.category.color,
      weight: isSelected ? 6 : 4,
      opacity: isSelected ? 0.95 : 0.6,
    }).addTo(climbLayer);

    const marker = L.marker([climb.lat, climb.lon], {
      icon: numberIcon(climb, isSelected),
      title: climb.name || 'Pass',
      zIndexOffset: isSelected ? 1000 : 0,
    }).addTo(climbLayer);
    marker.bindPopup(popupHtml(climb));
    marker.on('click', () => onMarkerClick?.(climb));
    climbMarkers.set(climb.id, { marker, line });
  }
}

// Nur die Auffahrten EINES Anstiegs zeigen, jede in ihrer Farbe (CLIMB_SIDES.colors).
// Startpunkt = Kreis mit der Nummer der Auffahrt, oben ein Ziel-Punkt. Klick wählt die Auffahrt.
export function showClimbSides(map, sides, chosenIndex, onPick) {
  if (climbLayer) climbLayer.remove();
  climbMarkers.clear();
  climbLayer = L.layerGroup().addTo(map);
  const bounds = L.latLngBounds([]);
  // gewählte Auffahrt zuletzt zeichnen (liegt oben)
  const order = sides.map((_, i) => i).sort((a, b) => (a === chosenIndex) - (b === chosenIndex));
  for (const i of order) {
    const side = sides[i];
    const chosen = i === chosenIndex;
    const latLngs = side.line.map(([lat, lon]) => [lat, lon]);
    L.polyline(latLngs, { color: '#ffffff', weight: chosen ? 10 : 7, opacity: 0.9 }).addTo(climbLayer);
    const line = L.polyline(latLngs, { color: side.color, weight: chosen ? 6 : 4, opacity: chosen ? 1 : 0.8 })
      .addTo(climbLayer);
    line.bindTooltip(`Auffahrt ${i + 1} (${side.colorName}): ${escapeHtml(side.sideLabel)}`, { sticky: true });
    line.on('click', () => onPick(i));
    const foot = L.marker(latLngs[0], {
      icon: L.divIcon({
        className: '',
        html: `<div class="side-pin${chosen ? ' chosen' : ''}" style="background:${side.color};color:${side.textColor}">${i + 1}</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      }),
      title: `Auffahrt ${i + 1}: ${side.sideLabel}`,
      zIndexOffset: chosen ? 1000 : 0,
    }).addTo(climbLayer);
    foot.on('click', () => onPick(i));
    latLngs.forEach((p) => bounds.extend(p));
  }
  const top = sides[0];
  L.marker([top.lat, top.lon], {
    icon: L.divIcon({ className: '', html: '<div class="side-top">▲</div>', iconSize: [20, 20], iconAnchor: [10, 10] }),
    title: top.name || 'Passhöhe',
    zIndexOffset: 2000,
  }).addTo(climbLayer);
  if (bounds.isValid()) map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14 });
}

export function focusClimb(map, climb) {
  const entry = climbMarkers.get(climb.id);
  if (!entry) return;
  map.fitBounds(entry.line.getBounds().extend(entry.marker.getLatLng()), { padding: [40, 40], maxZoom: 14 });
  entry.marker.openPopup();
}

// Ausschnitt so wählen, dass Start und alle Anstiege sichtbar sind
export function fitToClimbs(map, start, climbs) {
  const points = [[start.lat, start.lon], ...climbs.map((c) => [c.lat, c.lon])];
  if (points.length > 1) map.fitBounds(points, { padding: [30, 30], maxZoom: 12 });
}

function numberIcon(climb, isSelected) {
  const style = `background:${climb.category.color};color:${climb.category.textColor}`;
  return L.divIcon({
    className: '',
    html: `<div class="climb-pin${isSelected ? ' selected' : ''}" style="${style}">${climb.number}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14],
  });
}

// ----- Geplante Route -----
let routeLayer = null;
let hoverMarker = null;

// coordinates: [[lon, lat, ele], …] von OpenRouteService
export function showRoute(map, coordinates) {
  clearRoute(map);
  const latLngs = coordinates.map(([lon, lat]) => [lat, lon]);
  routeLayer = L.layerGroup().addTo(map);
  // weißer Rand + farbige Linie, damit die Route auf jeder Karte gut sichtbar ist
  const outline = L.polyline(latLngs, { color: MAP_STYLE.routeOutline, weight: 9, opacity: 0.9 }).addTo(routeLayer);
  const line = L.polyline(latLngs, { color: MAP_STYLE.route, weight: 5, opacity: 0.95 }).addTo(routeLayer);
  // Route unter die farbigen Anstiegslinien legen (erst Linie, dann Rand nach hinten)
  line.bringToBack();
  outline.bringToBack();
  map.fitBounds(L.latLngBounds(latLngs), { padding: [30, 30] });
}

export function clearRoute(map) {
  if (routeLayer) routeLayer.remove();
  routeLayer = null;
  showHoverPoint(map, null);
}

// Punkt auf der Karte, der der Maus im Höhenprofil folgt
export function showHoverPoint(map, point) {
  if (!point) {
    if (hoverMarker) hoverMarker.remove();
    hoverMarker = null;
    return;
  }
  if (!hoverMarker) {
    hoverMarker = L.circleMarker([point.lat, point.lon], {
      radius: 7, color: '#ffffff', weight: 3, fillColor: MAP_STYLE.hoverFill, fillOpacity: 1,
    }).addTo(map);
  } else {
    hoverMarker.setLatLng([point.lat, point.lon]);
  }
}

// ----- Mehrere Routen (Ordner-Übersicht), jede in eigener Farbe -----
let collectionLayer = null;

// entries: [{ id, label, color, coordinates: [[lon, lat, ele], …] }]
export function showRouteCollection(map, entries, onClick) {
  clearRouteCollection();
  if (entries.length === 0) return;
  collectionLayer = L.layerGroup().addTo(map);
  const bounds = L.latLngBounds([]);
  for (const entry of entries) {
    const latLngs = entry.coordinates.map(([lon, lat]) => [lat, lon]);
    L.polyline(latLngs, { color: '#ffffff', weight: 8, opacity: 0.85 }).addTo(collectionLayer);
    const line = L.polyline(latLngs, { color: entry.color, weight: 4, opacity: 0.95 }).addTo(collectionLayer);
    line.bindTooltip(escapeHtml(entry.label), { sticky: true });
    line.on('click', () => onClick?.(entry.id));
    bounds.extend(line.getBounds());
  }
  if (bounds.isValid()) map.fitBounds(bounds, { padding: [30, 30] });
}

export function clearRouteCollection() {
  if (collectionLayer) collectionLayer.remove();
  collectionLayer = null;
}

// Route-Linie kurz ausblenden (z. B. während die Ordner-Übersicht gezeigt wird)
export function hideRouteLayer(map) {
  if (routeLayer) routeLayer.remove();
  showHoverPoint(map, null);
}

export function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
