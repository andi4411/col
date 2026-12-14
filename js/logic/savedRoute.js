// Wandelt eine berechnete Rundtour in einen speicherbaren Datensatz um – und zurück.
// Gespeichert werden die echten Routenpunkte von OpenRouteService (auf ~10 cm gerundet)
// und die auf der Route gemessenen Anstiege. Das geglättete Höhenprofil und die Fahrzeit
// werden beim Öffnen daraus neu berechnet (so gelten immer die aktuellen Einstellungen).

import { buildProfile } from './profile.js';
import { smoothRoute } from './climbs.js';
import { estimateRidingTime } from './ridingTime.js';
import { locateClimbsOnRoute } from './roundtrip.js';

const r6 = (x) => Math.round(x * 1e6) / 1e6;
const r1 = (x) => Math.round(x * 10) / 10;

export function routeRecordFromPlan(plan, { name, start, wishDistanceKm, wishTime }) {
  const coordinates = plan.coordinates.map(([lon, lat, ele]) => [r6(lon), r6(lat), Number.isFinite(ele) ? r1(ele) : null]);
  const climbs = plan.climbs.map((c) => ({ ...c, line: c.line?.map(([lat, lon]) => [r6(lat), r6(lon)]) }));
  return {
    name,
    bikeType: plan.bikeType || 'road', // Rennrad oder Gravel
    start: { lat: start.lat, lon: start.lon, name: start.name },
    wishDistanceKm: wishDistanceKm ?? null,
    wishTime: wishTime ?? null,
    plan: {
      coordinates,
      distanceM: plan.distanceM,
      ascentM: plan.ascentM,
      climbs,
      distanceVerdict: plan.distanceVerdict,
      detourNote: plan.detourNote || null,
      unpavedM: plan.unpavedM ?? null,
      flat: plan.flat || false,          // Runde ohne gewählte Anstiege
      doubledM: plan.doubledM ?? null,   // Meter „hin und zurück auf derselben Straße“
    },
    stats: {
      distanceM: plan.distanceM,
      ascentM: plan.ascentM,
      climbCount: plan.climbs.filter((c) => !c.missing).length,
    },
  };
}

// Baut aus einer gespeicherten Route wieder ein "plan"-Objekt, wie es die Anzeige erwartet.
export function planFromRecord(route) {
  const saved = route.plan;
  const profile = smoothRoute(buildProfile(saved.coordinates));
  // Anstiege mit dem aktuellen Verfahren und den aktuellen Kategorie-Grenzen neu vermessen
  // (gleiche Routenpunkte → gleiche Strecke, nur die Auswertung ist aktuell)
  const climbs = locateClimbsOnRoute(profile, saved.climbs);
  return {
    coordinates: saved.coordinates,
    profile,
    distanceM: saved.distanceM,
    ascentM: saved.ascentM,
    climbs,
    ridingTime: estimateRidingTime(profile),
    distanceVerdict: saved.distanceVerdict,
    detourNote: saved.detourNote,
    unpavedM: saved.unpavedM ?? null,
    flat: saved.flat || false,
    doubledM: saved.doubledM ?? 0,
    bikeType: route.bikeType || 'road', // ältere Routen (vor Radtyp-Auswahl) sind Rennrad-Routen
  };
}
