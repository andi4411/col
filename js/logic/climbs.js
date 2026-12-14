// Findet Anstiege rund um einen Startort und berechnet ihre Kennzahlen.
//
// Ablauf:
// 1. Pässe aus zwei Quellen: OpenStreetMap (Overpass, nur Pässe an Straßen) und
//    das quäldich-Pässelexikon (lokale Datei). Doppelte werden zusammengefasst.
// 2. Für jeden Pass holt OpenRouteService die echte Fahrradroute vom Start zur
//    Passhöhe – mit Höhenwert an jedem Punkt.
// 3. Aus dem Ende dieses Höhenprofils wird der zusammenhängende Anstieg bis zur
//    Passhöhe herausgeschnitten. Daraus: Länge, Höhenmeter, Ø- und max. Steigung.
// 4. Anstiege mit Schotter/Erde bzw. auf Forst-/Wirtschaftswegen werden ausgeblendet
//    (Belag aus OpenStreetMap, geliefert von OpenRouteService).
// Es wird nichts geschätzt oder erfunden: Fehlen Daten, fällt der Pass weg.

import { CLIMB_SEARCH, CLIMB_DETECTION, CLIMB_SIDES, SURFACE_CHECK, BIKE_TYPES, DEFAULT_BIKE_TYPE } from '../settings.js';
import { findPasses } from '../api/overpass.js';
import { findQuaeldichPasses } from '../api/quaeldich.js';
import { routeWithElevation } from '../api/ors.js';
import { buildProfile, smoothProfile, distanceM, elevationAt } from './profile.js';
import { climbPoints, categoryFor, categoryRank } from './categories.js';
import { readCache, writeCache } from '../storage/cache.js';
import { surfaceStats, isRoadBikeSurface, trailingUnpaved } from './surface.js';

export function searchRadiusKm(wishDistanceKm) {
  const raw = wishDistanceKm * CLIMB_SEARCH.radiusFactor;
  return Math.min(CLIMB_SEARCH.maxRadiusKm, Math.max(CLIMB_SEARCH.minRadiusKm, raw));
}

// Hauptfunktion. bikeType: 'road' (Rennrad) oder 'gravel' (siehe BIKE_TYPES in settings.js).
// onProgress(text) meldet den Fortschritt an die Oberfläche.
export async function findClimbs(config, start, wishDistanceKm, bikeType = DEFAULT_BIKE_TYPE, onProgress = () => {}) {
  const bike = BIKE_TYPES[bikeType] || BIKE_TYPES[DEFAULT_BIKE_TYPE];
  const radiusKm = searchRadiusKm(wishDistanceKm);
  const useOsm = CLIMB_SEARCH.useOpenStreetMap;
  onProgress(useOsm
    ? `Suche Pässe im Umkreis von ${Math.round(radiusKm)} km (quäldich und OpenStreetMap) … kann bis zu einer Minute dauern`
    : `Suche Pässe im Umkreis von ${Math.round(radiusKm)} km …`);

  // Quellen gleichzeitig abfragen; fällt eine aus, geht es mit der anderen weiter.
  // OpenStreetMap nur, wenn in settings.js eingeschaltet.
  const [osmResult, qdResult] = await Promise.allSettled([
    useOsm ? findPasses(config, start, radiusKm * 1000, CLIMB_SEARCH.roadTypes) : Promise.resolve([]),
    findQuaeldichPasses(start, radiusKm * 1000),
  ]);
  if (osmResult.status === 'rejected' && qdResult.status === 'rejected') {
    throw new Error(`Keine Pass-Quelle erreichbar. ${osmResult.reason.message} ${qdResult.reason.message}`);
  }
  if (!useOsm && qdResult.status === 'rejected') {
    throw new Error(`${qdResult.reason.message} Bitte die Datei wie in data/LIZENZ.txt beschrieben herunterladen – oder OpenStreetMap in js/settings.js einschalten.`);
  }
  const warnings = [];
  if (osmResult.status === 'rejected') warnings.push(`OpenStreetMap nicht verfügbar (${osmResult.reason.message}) – nur quäldich-Pässe.`);
  if (qdResult.status === 'rejected') warnings.push(`quäldich-Daten nicht verfügbar (${qdResult.reason.message}) – nur OpenStreetMap-Pässe.`);
  const osmPasses = osmResult.status === 'fulfilled' ? osmResult.value : [];
  const qdPasses = qdResult.status === 'fulfilled' ? qdResult.value : [];

  let passes = mergePasses(osmPasses, qdPasses);
  const sourceCounts = {
    osm: passes.filter((p) => p.sources.includes('osm')).length,
    quaeldich: passes.filter((p) => p.sources.includes('quaeldich')).length,
    both: passes.filter((p) => p.sources.length === 2).length,
  };

  // Nächstgelegene zuerst, auf Höchstzahl begrenzen
  passes.forEach((p) => { p.airDistanceM = distanceM(start.lat, start.lon, p.lat, p.lon); });
  passes.sort((a, b) => a.airDistanceM - b.airDistanceM);
  const totalFound = passes.length;
  passes = passes.slice(0, CLIMB_SEARCH.maxPasses);

  const climbs = [];
  const skipped = { tooFar: 0, noRoute: 0, tooSmall: 0, notOnRoad: 0, unpaved: 0 };

  for (let i = 0; i < passes.length; i++) {
    const pass = passes[i];
    onProgress(`Berechne Anstieg ${i + 1} von ${passes.length}: ${pass.name || 'Pass ohne Namen'} …`);

    // Je Radtyp eigener Zwischenspeicher (andere Route, anderer Anstieg). Rennrad ohne Zusatz,
    // damit bereits gespeicherte Rennrad-Ergebnisse weiter gelten.
    const bikeKey = bikeType === 'road' ? '' : `${bikeType}:`;
    const cacheKey = `climb:v9:${bikeKey}${pass.id}:${start.lat.toFixed(3)},${start.lon.toFixed(3)}`;
    let result = readCache(cacheKey);

    if (!result) {
      try {
        const route = await routeWithElevation(config, [start, pass], bike.orsProfile);
        result = analyseApproach(pass, route, bike);
      } catch (error) {
        // Schlüssel- oder Kontingentprobleme betreffen alle weiteren Pässe → abbrechen
        if (error.status === 401 || error.status === 403 || error.status === 429) throw error;
        // 404 = "keine Route möglich" ist eine endgültige Antwort und darf gemerkt werden;
        // andere Fehler (Netzwerk, Server) nicht – beim nächsten Mal klappt es vielleicht
        result = { skip: 'noRoute', final: error.status === 404 };
      }
      if (result.skip !== 'noRoute' || result.final) writeCache(cacheKey, result);
    }

    if (result.skip) {
      skipped[result.skip]++;
      continue;
    }
    // Nur Rennrad-taugliche Anstiege (Asphalt). Entscheidung nicht zwischengespeichert,
    // damit geänderte Einstellungen sofort wirken.
    if (bike.pavedOnly && !isRoadBikeSurface(result.surface)) {
      skipped.unpaved++;
      continue;
    }
    // Name und Quellen immer aktuell vom Pass übernehmen (nicht aus dem Zwischenspeicher)
    result = {
      ...result,
      name: pass.name,
      sources: pass.sources,
      osmId: pass.osmId ?? null,
      quaeldichId: pass.quaeldichId ?? null,
      sourceEle: pass.sourceEle ?? null,
    };
    // Pass muss für eine Rundtour erreichbar sein: hin und zurück ≤ Wunschdistanz
    if (result.approachDistanceM * 2 > wishDistanceKm * 1000) {
      skipped.tooFar++;
      continue;
    }
    climbs.push(result);
  }

  // Schwerste Anstiege zuerst; die Nummer bleibt dann für Liste und Karte gleich
  climbs.sort((a, b) => b.points - a.points);
  climbs.forEach((climb, index) => {
    climb.number = index + 1;
    climb.category = categoryFor(climb.points);
    climb.categoryRank = categoryRank(climb.category);
  });

  return { climbs, radiusKm, totalFound, evaluated: passes.length, skipped, sourceCounts, warnings, usedOsm: useOsm };
}

// Fasst Pässe aus OpenStreetMap und quäldich zusammen.
// Liegen zwei Pässe näher als mergeDistanceM beieinander, ist es derselbe Pass:
// Er bekommt den quäldich-Namen und den Link, bleibt aber nur einmal in der Liste.
function mergePasses(osmPasses, qdPasses) {
  const merged = osmPasses.map((p) => ({ ...p, sources: ['osm'] }));
  for (const qd of qdPasses) {
    let nearest = null;
    let nearestDist = Infinity;
    for (const osm of merged) {
      if (!osm.sources.includes('osm') || osm.quaeldichId) continue;
      const d = distanceM(qd.lat, qd.lon, osm.lat, osm.lon);
      if (d < nearestDist) { nearest = osm; nearestDist = d; }
    }
    if (nearest && nearestDist <= CLIMB_SEARCH.mergeDistanceM) {
      nearest.quaeldichId = qd.quaeldichId;
      nearest.name = qd.name || nearest.name;
      nearest.sources = ['osm', 'quaeldich'];
    } else {
      merged.push({ ...qd, sources: ['quaeldich'] });
    }
  }
  return merged;
}

// Wertet die Anfahrt vom Start zum Pass aus.
export function analyseApproach(pass, route, bike, segmentOptions = {}) {
  const rawProfile = buildProfile(route.coordinates);
  if (rawProfile.length < 2) return { skip: 'noRoute' };

  // Endet die Radroute weit vom Passpunkt entfernt, liegt der Pass nicht an
  // einer für Rennräder befahrbaren Straße (z. B. Schotterweg zur Alm).
  const last = rawProfile[rawProfile.length - 1];
  if (distanceM(last.lat, last.lon, pass.lat, pass.lon) > CLIMB_SEARCH.maxSnapDistanceM) {
    return { skip: 'notOnRoad' };
  }
  // Endet die Asphaltstraße kurz vor dem Passpunkt und führt nur noch ein Schotterweg
  // hinauf, endet der Anstieg am Ende des Asphalts (z. B. Wallberg).
  let ridden = rawProfile;
  const gravelEnd = trailingUnpaved(rawProfile, route.extras);
  const pavedEndCut = bike.pavedOnly && gravelEnd.lengthM > 0 && gravelEnd.lengthM <= SURFACE_CHECK.maxUnpavedEndM;
  if (pavedEndCut) ridden = rawProfile.slice(0, gravelEnd.index + 1);
  if (ridden.length < 2) return { skip: 'unpaved' };

  const profile = smoothRoute(ridden);
  const segment = climbSegmentEndingAt(profile, profile.length - 1, segmentOptions);
  const stats = measureClimb(profile, segment);
  if (!stats) return { skip: 'tooSmall' };

  const top = profile[segment.endIndex];
  return {
    id: pass.id,
    osmId: pass.osmId,
    name: pass.name,
    // Gipfelpunkt des gefahrenen Anstiegs (bei Schotter-Ende: Ende des Asphalts)
    lat: pavedEndCut ? round5(top.lat) : pass.lat,
    lon: pavedEndCut ? round5(top.lon) : pass.lon,
    pavedEndCutM: pavedEndCut ? gravelEnd.lengthM : 0,
    ...stats,
    // Belag auf dem Anstieg (Fuß → Gipfel)
    surface: surfaceStats(rawProfile, route.extras, stats.startDistM, stats.endDistM),
    approachDistanceM: Math.round(route.distanceM),
    // Punkt der Anfahrt ca. 500 m unterhalb des Fußes: zeigt, über welche Straße man kommt (für „andere Auffahrten“)
    approachPoint: pointBefore(profile, segment.startIndex, 500),
    // … und ca. 10 km unterhalb (bzw. dein Start): von dort misst „andere Auffahrten“ die ganze Auffahrt deiner Straße
    approachFarPoint: pointBefore(profile, segment.startIndex, 10000) || [round5(profile[0].lat), round5(profile[0].lon)],
    source: 'Höhen: OpenRouteService (cycling-road), über 200 m geglättet',
  };
}

// Geglättetes Höhenprofil einer Route (Einstellungen aus settings.js)
export function smoothRoute(rawProfile) {
  return smoothProfile(rawProfile, CLIMB_DETECTION.smoothingStepM, CLIMB_DETECTION.smoothingWindowM);
}

// Kennzahlen eines Anstiegs-Abschnitts im (geglätteten) Profil.
// Liefert null, wenn es kein nennenswerter Anstieg ist.
export function measureClimb(profile, segment) {
  const lengthM = segment.end.dist - segment.start.dist;
  const gainM = segment.end.ele - segment.start.ele;
  if (lengthM <= 0 || gainM < CLIMB_DETECTION.minGainM) return null;

  const climbProfile = profile.slice(segment.startIndex, segment.endIndex + 1);
  const avgGradient = (gainM / lengthM) * 100;
  return {
    topEle: Math.round(segment.end.ele),
    startEle: Math.round(segment.start.ele),
    startDistM: Math.round(segment.start.dist),
    endDistM: Math.round(segment.end.dist),
    lengthM: Math.round(lengthM),
    gainM: Math.round(gainM),
    avgGradient: round1(avgGradient),
    maxGradient: round1(maxGradient(climbProfile, CLIMB_DETECTION.maxGradientWindowM)),
    points: Math.round(climbPoints(lengthM, avgGradient)),
    kmSegments: kmSegments(climbProfile),
    // Linie des Anstiegs für die Karte (jeder 3. Punkt genügt zum Zeichnen)
    line: climbProfile.filter((_, i) => i % 3 === 0 || i === climbProfile.length - 1)
      .map((p) => [round5(p.lat), round5(p.lon), Math.round(p.ele)]),
  };
}

// Findet den Anstieg, der nahe bei Index nearIndex (der Passhöhe) endet:
// Passhöhe = höchster Punkt bis 300 m davor/danach. Von dort rückwärts bis zum
// ersten flachen Kilometer (bzw. höchstens bis zum Tiefpunkt) – dort ist der Fuß.
// Option ignoreDips (für „andere Auffahrten“): ohne Schritt 2 – die Auffahrt reicht bis zum tiefsten Punkt
// (Gegenabfahrten bis dipToleranceM erlaubt), nur flache Kilometer am Fuß werden abgeschnitten (Schritt 4).
export function climbSegmentEndingAt(profile, nearIndex, { ignoreDips = false, fromStart = false } = {}) {
  let endIndex = nearIndex;
  const nearDist = profile[nearIndex].dist;
  for (let i = 0; i < profile.length; i++) {
    if (Math.abs(profile[i].dist - nearDist) <= 300 && profile[i].ele > profile[endIndex].ele) endIndex = i;
  }

  // Fester Startpunkt (eigene Liste): der Anstieg beginnt genau am Anfang der Route
  if (fromStart) return { startIndex: 0, endIndex, start: profile[0], end: profile[endIndex] };

  // 1. Äußerste Grenze: rückwärts bis zum tiefsten Punkt (kleine Gegenanstiege toleriert)
  let lowestIndex = ignoreDips ? lowestWithDips(profile, endIndex) : endIndex;
  for (let i = endIndex - 1; i >= 0 && !ignoreDips; i--) {
    if (profile[i].ele < profile[lowestIndex].ele) {
      lowestIndex = i;
    } else if (profile[i].ele - profile[lowestIndex].ele > CLIMB_DETECTION.dipToleranceM) {
      break;
    }
  }

  // 2. Vom Gipfel rückwärts gehen und dort aufhören, wo davor ein flacher Abschnitt liegt
  //    (die letzten flatStopLengthM Meter haben weniger als flatStopGradientPercent).
  //    So zählen wellige Anfahrten im Tal nicht mehr zum Anstieg.
  //    Erst prüfen, wenn man schon dipToleranceM unter dem Gipfel ist (flache Gipfelplateaus).
  const { flatStopLengthM, flatStopGradientPercent, dipToleranceM } = CLIMB_DETECTION;
  let stopIndex = lowestIndex;
  for (let i = endIndex - 1; i > lowestIndex && !ignoreDips; i--) {
    if (profile[endIndex].ele - profile[i].ele < dipToleranceM) continue;
    const behindDist = profile[i].dist - flatStopLengthM;
    if (behindDist < profile[lowestIndex].dist) break;
    const gradient = ((profile[i].ele - elevationAt(profile, behindDist)) / flatStopLengthM) * 100;
    if (gradient < flatStopGradientPercent) { stopIndex = i; break; }
  }

  // 3. Fuß = tiefster Punkt zwischen dieser Stelle und dem Gipfel
  let startIndex = stopIndex;
  for (let i = stopIndex; i < endIndex; i++) {
    if (profile[i].ele < profile[startIndex].ele) startIndex = i;
  }

  // 4. Flache Anfahrt am Fuß abschneiden
  const { startCheckLengthM, startMinGradientPercent } = CLIMB_DETECTION;
  while (startIndex < endIndex) {
    const here = profile[startIndex];
    const aheadDist = Math.min(here.dist + startCheckLengthM, profile[endIndex].dist);
    const span = aheadDist - here.dist;
    if (span <= 0) break;
    const gradient = ((elevationAt(profile, aheadDist) - here.ele) / span) * 100;
    if (gradient >= startMinGradientPercent) break;
    startIndex++;
  }

  // 5. Nur ganze Auffahrten (andere Auffahrten): Fuß feiner setzen, damit er dort liegt, wo es wirklich
  //    losgeht (Wunsch des Nutzers, Auerberg: ab Bernbeuren/Stötten/Oberkehlen, nicht weit draußen im Tal).
  if (ignoreDips) startIndex = refineWholeAscentFoot(profile, startIndex, endIndex);

  return { startIndex, endIndex, start: profile[startIndex], end: profile[endIndex] };
}

// Steilster Abschnitt, gemessen über ein gleitendes Fenster fester Länge
function maxGradient(profile, windowM) {
  const total = profile[profile.length - 1].dist - profile[0].dist;
  if (total < windowM) {
    return ((profile[profile.length - 1].ele - profile[0].ele) / total) * 100;
  }
  let best = -Infinity;
  for (let i = 0; i < profile.length; i++) {
    const fromDist = profile[i].dist;
    const toDist = fromDist + windowM;
    if (toDist > profile[profile.length - 1].dist) break;
    const gradient = ((elevationAt(profile, toDist) - profile[i].ele) / windowM) * 100;
    if (gradient > best) best = gradient;
  }
  return best;
}

// Steigung pro Kilometer (letzter Abschnitt ggf. kürzer) – für das Roadbook
function kmSegments(profile) {
  const startDist = profile[0].dist;
  const totalM = profile[profile.length - 1].dist - startDist;
  const segments = [];
  for (let from = 0; from < totalM; from += 1000) {
    const to = Math.min(from + 1000, totalM);
    if (to - from < 50) break; // Mini-Rest ignorieren
    const eleFrom = elevationAt(profile, startDist + from);
    const eleTo = elevationAt(profile, startDist + to);
    segments.push({
      fromM: Math.round(from),
      toM: Math.round(to),
      gradient: round1(((eleTo - eleFrom) / (to - from)) * 100),
    });
  }
  return segments;
}

const round1 = (x) => Math.round(x * 10) / 10;
const round5 = (x) => Math.round(x * 1e5) / 1e5;

// Tiefster Punkt einer ganzen Auffahrt (für „andere Auffahrten“): rückwärts vom Gipfel. Eine Gegenabfahrt
// (Kuppe, dann wieder tiefer) wird übersprungen, wenn sie höchstens dipToleranceM hoch ist oder höchstens
// CLIMB_SIDES.dipShare der Höhenmeter bis zum Gipfel ausmacht (max. CLIMB_SIDES.maxDipM).
// Beispiel Kühtai von Haiming: hinauf auf 1.703 m, 161 m hinab nach Ochsengarten, dann zum Pass (2.017 m).
function lowestWithDips(profile, endIndex) {
  const top = profile[endIndex].ele;
  const tol = CLIMB_DETECTION.dipToleranceM;
  let lowest = endIndex;
  let peak = -Infinity; // höchster Punkt seit (rückwärts) dem bisher tiefsten
  let i = endIndex - 1;
  while (i >= 0) {
    const ele = profile[i].ele;
    if (ele >= profile[lowest].ele) {
      peak = Math.max(peak, ele);
      // höher als der Gipfel oder Kuppe zu hoch → davor beginnt etwas anderes
      if (peak >= top || peak - profile[lowest].ele > CLIMB_SIDES.maxDipM) break;
      i--;
      continue;
    }
    // Wieder tiefer als bisher: Talboden dahinter suchen (bis es um mehr als tol wieder ansteigt)
    let minIdx = i;
    let j = i - 1;
    for (; j >= 0; j--) {
      if (profile[j].ele < profile[minIdx].ele) minIdx = j;
      else if (profile[j].ele - profile[minIdx].ele > tol) break;
    }
    const dip = peak - profile[lowest].ele; // Höhe der Gegenabfahrt (-Infinity = keine)
    const allowed = Math.max(tol, Math.min(CLIMB_SIDES.maxDipM, CLIMB_SIDES.dipShare * (top - profile[minIdx].ele)));
    if (dip > allowed) break;
    lowest = minIdx;
    peak = -Infinity;
    i = minIdx - 1;
  }
  return lowest;
}

// Punkt [lat, lon] etwa beforeM Meter vor Index index im Profil (oder null, wenn die Route dort erst beginnt)
function pointBefore(profile, index, beforeM) {
  const target = profile[index].dist - beforeM;
  if (target < 0) return null;
  let i = index;
  while (i > 0 && profile[i].dist > target) i--;
  return [round5(profile[i].lat), round5(profile[i].lon)];
}

// Fuß einer ganzen Auffahrt verfeinern (Einstellungen CLIMB_SIDES.foot…):
// a) Kleiner Buckel am Fuß: Geht es danach wieder hinab (Senke, höchstens footDipLiftM über dem Fuß),
//    beginnt der Anstieg in der letzten solchen Senke (Auerberg ab Oberkehlen: 735 → 769 → 749 m, dann hinauf).
// b) Fast flache Anfahrt abschneiden: solange die nächsten footCheckLengthM Meter weniger als
//    footMinGradientPercent haben (Auerberg ab Bernbeuren: erst 1,8 km mit ca. 2 %, dann richtig bergauf).
function refineWholeAscentFoot(profile, startIndex, endIndex) {
  const { footDipLiftM, footDipShare, footDipMinDropM, footCheckLengthM, footMinGradientPercent } = CLIMB_SIDES;
  const base = profile[startIndex].ele;
  const limit = base + Math.min(footDipLiftM, footDipShare * (profile[endIndex].ele - base));
  let foot = startIndex;
  let highest = base;
  for (let i = startIndex + 1; i < endIndex; i++) {
    const ele = profile[i].ele;
    if (ele > limit) break; // höherer Buckel = echter Anstieg, nicht überspringen
    highest = Math.max(highest, ele);
    const isLow = ele <= profile[i - 1].ele && ele <= profile[i + 1].ele;
    if (isLow && highest - ele >= footDipMinDropM) {
      foot = i;
      highest = ele;
    }
  }
  while (foot < endIndex) {
    const here = profile[foot];
    const aheadDist = Math.min(here.dist + footCheckLengthM, profile[endIndex].dist);
    const span = aheadDist - here.dist;
    if (span <= 0) break;
    if (((elevationAt(profile, aheadDist) - here.ele) / span) * 100 >= footMinGradientPercent) break;
    foot++;
  }
  return foot;
}
