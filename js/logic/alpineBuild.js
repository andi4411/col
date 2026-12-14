// Berechnet die Auffahrten eines Passes für das Anstiege-Verzeichnis (wird nur von der Bauseite benutzt).
//
// Ablauf je Pass:
// 1. Rund um den Pass (ALPINE_BUILD.bearings, ~25 km Luftlinie) sucht die Ortssuche je Himmelsrichtung
//    den nächsten Ort. Von diesem Ort holt OpenRouteService die echte Radroute zur Passhöhe (mit Höhen).
//    Ist die Passhöhe auf „cycling-road“ nicht erreichbar (z. B. Schotterpass), wird „cycling-regular“ versucht.
// 2. Aus dem Ende jedes Höhenprofils wird der Anstieg herausgeschnitten – mit demselben Verfahren wie in
//    „Planen“ (climbSegmentEndingAt / measureClimb), nur mit milderer Flach-Grenze (ganze Auffahrt vom Tal).
// 3. Gleiche Auffahrten zählen einmal: liegt der Fuß einer Auffahrt auf der Linie einer anderen, bleibt
//    die längere. Verschiedene Täler (z. B. Stelvio von Prad und von Bormio) bleiben beide.
// 4. Startort, Land und Region der Auffahrt kommen von der Ortssuche am Fuß der Auffahrt.
// Nichts wird geschätzt: Liefert ein Dienst nichts, fehlt die Auffahrt (mit Grund im Bericht).

import { ALPINE_BUILD, CLIMB_DETECTION } from '../settings.js';
import { routeWithElevation } from '../api/ors.js';
import { placeInfoAt, searchPlaces } from '../api/geocode.js';
import { buildProfile, distanceM } from './profile.js';
import { smoothRoute, climbSegmentEndingAt, measureClimb } from './climbs.js';
import { surfaceStats } from './surface.js';

const round5 = (x) => Math.round(x * 1e5) / 1e5;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Punkt in Himmelsrichtung bearing (Grad) und Entfernung distKm vom Ausgangspunkt (Näherung)
function pointAt(origin, bearingDeg, distKm) {
  const rad = (bearingDeg * Math.PI) / 180;
  const dLat = (Math.cos(rad) * distKm) / 111.32;
  const dLon = (Math.sin(rad) * distKm) / (111.32 * Math.cos((origin.lat * Math.PI) / 180));
  return { lat: origin.lat + dLat, lon: origin.lon + dLon };
}

// Wie viel Prozent der Punkte der Linie a liegen (≤ toleranceM) auf der Linie b?
function overlapShare(a, b, toleranceM) {
  const near = a.filter((p) => b.some((q) => distanceM(p[0], p[1], q[0], q[1]) <= toleranceM)).length;
  return near / a.length;
}

// Route vom Startort zur Passhöhe; erst Rennrad-Profil, sonst normales Rad
async function routeToPass(config, from, pass) {
  const points = [from, { lat: pass.lat, lon: pass.lon }];
  try {
    return { route: await routeWithElevation(config, points, 'cycling-road'), profile: 'cycling-road' };
  } catch (error) {
    if (error.status === 401 || error.status === 403 || error.status === 429) throw error;
    const route = await routeWithElevation(config, points, 'cycling-regular');
    return { route, profile: 'cycling-regular' };
  }
}

// Route von einem Startort zur Passhöhe und Auffahrt daraus messen.
// Ergebnis: { climb } oder { reason } (Text für den Bericht) oder { partial: Fuß-Punkt } wenn die
// Route vorher über eine höhere Stelle führt (Auffahrt wäre unvollständig).
async function attempt(config, pass, place, cfg) {
  let result;
  try {
    result = await routeToPass(config, { lat: place.lat, lon: place.lon }, pass);
  } catch (error) {
    if (error.status === 401 || error.status === 403 || error.status === 429) throw error;
    return { reason: error.message };
  }
  const { route, profile: orsProfile } = result;
  const raw = buildProfile(route.coordinates);
  if (raw.length < 2) return { reason: 'leere Route' };
  const last = raw[raw.length - 1];
  const gap = distanceM(last.lat, last.lon, pass.lat, pass.lon);
  if (gap > 250) return { reason: `Route endet ${Math.round(gap)} m vom Pass entfernt.` };

  const profile = smoothRoute(raw);
  // Festgelegter Startort (pass.starts): Die Auffahrt beginnt dort, wo der Nutzer sie festgelegt hat (Ort = Fuß).
  // Sonst wird der Anstieg am Routenende automatisch herausgeschnitten.
  const segment = pass.starts
    ? { startIndex: 0, endIndex: profile.length - 1, start: profile[0], end: profile[profile.length - 1] }
    : climbSegmentEndingAt(profile, profile.length - 1);
  const stats = measureClimb(profile, segment);
  if (!stats || stats.gainM < cfg.minGainM) return { reason: `kein nennenswerter Anstieg (unter ${cfg.minGainM} Hm).` };
  // Passhöhe im Höhenmodell passt zur bekannten Höhe? Sonst ist es vermutlich der falsche Punkt.
  if (pass.sourceEle != null && Math.abs(stats.topEle - pass.sourceEle) > cfg.maxEleDiffM) {
    return { reason: `Höhe oben ${Math.round(stats.topEle)} m, erwartet ${pass.sourceEle} m – verworfen.` };
  }
  // Festgelegter Startort: Plausibilität der Route prüfen (Umweg oder gar kein richtiger Anstieg)
  if (pass.starts) {
    const straightM = distanceM(place.lat, place.lon, pass.lat, pass.lon);
    if (stats.lengthM > cfg.maxClimbLengthM || stats.lengthM > cfg.maxDetourFactor * Math.max(straightM, 3000)) {
      return { reason: `Route ${(stats.lengthM / 1000).toFixed(1)} km bei ${(straightM / 1000).toFixed(1)} km Luftlinie (Umweg).` };
    }
    if (stats.avgGradient < cfg.minAvgGradient) {
      return { reason: `Ø ${stats.avgGradient.toFixed(1)} % – von hier kein richtiger Anstieg.` };
    }
  }

  const climbProfile = profile.slice(segment.startIndex, segment.endIndex + 1);
  const foot = climbProfile[0];
  const top = climbProfile[climbProfile.length - 1];
  const routeMinEle = Math.min(...profile.map((p) => p.ele));
  if (!pass.starts && stats.startEle - routeMinEle > cfg.maxFootAboveRouteMinM) {
    return { partial: { lat: foot.lat, lon: foot.lon }, reason: `Route führt vorher über eine höhere Stelle (Fuß ${Math.round(stats.startEle)} m, tiefster Punkt ${Math.round(routeMinEle)} m).` };
  }

  // Gespeicherte Linie: ein Punkt alle profileStepM Meter (Karte + Höhenprofil)
  const stepIdx = Math.max(1, Math.round(cfg.profileStepM / 20));
  const line = climbProfile
    .filter((_, k) => k % stepIdx === 0 || k === climbProfile.length - 1)
    .map((p) => [round5(p.lat), round5(p.lon), Math.round(p.ele)]);
  const unpavedM = surfaceStats(raw, route.extras, stats.startDistM, stats.endDistM).unpavedM;
  return {
    climb: {
      slug: pass.slug,
      name: pass.name,
      foot: { lat: round5(foot.lat), lon: round5(foot.lon) },
      top: { lat: round5(top.lat), lon: round5(top.lon) },
      sourceEle: pass.sourceEle ?? null,
      topEle: stats.topEle,
      startEle: stats.startEle,
      lengthM: stats.lengthM,
      gainM: stats.gainM,
      avgGradient: stats.avgGradient,
      maxGradient: stats.maxGradient,
      points: stats.points,
      kmSegments: stats.kmSegments,
      line,
      unpavedM: Math.round(unpavedM),
      orsProfile,
      // Beginnt der Anstieg schon am Routenstart, kann er nach unten länger sein
      startsAtRouteStart: stats.startDistM < 300,
      _from: place.place,
    },
  };
}

async function placeNear(config, lat, lon) {
  try {
    const place = await placeInfoAt(config, lat, lon);
    await pause(500);
    return place && place.lat != null ? place : null;
  } catch (error) {
    if (error.status === 401 || error.status === 403) throw error;
    return null;
  }
}

// pass: { slug, name, lat, lon, sourceEle }
// Ergebnis: { climbs: [...], notes: [Text, …] } – wirft bei Schlüssel-/Kontingentfehlern
export async function buildPassClimbs(config, pass, onProgress = () => {}) {
  const found = [];
  const notes = [];
  const usedPlaces = new Set();
  const cfg = ALPINE_BUILD;

  // Für das Verzeichnis zählt die ganze Auffahrt vom Tal: flache Zwischenstücke beenden sie nicht
  const saved = { flat: CLIMB_DETECTION.flatStopGradientPercent };
  CLIMB_DETECTION.flatStopGradientPercent = cfg.flatStopGradientPercent;
  try {
    // Startorte: festgelegte Orte aus der Liste (pass.starts) oder – ohne Liste – je Himmelsrichtung der nächste Ort
    const steps = pass.starts || cfg.bearings;
    for (let i = 0; i < steps.length; i++) {
      const label = pass.starts ? "Start" : `Richtung ${steps[i]}°`;
      onProgress(`${pass.name}: ${pass.starts ? "Start " + steps[i] : "Richtung " + steps[i] + "°"} (${i + 1} von ${steps.length}) …`);

      let place;
      if (pass.starts) {
        // festgelegter Startort: Ortssuche (Treffer nahe am Pass bevorzugt), bester Treffer in Passnähe.
        // Gleichnamige Orte weit weg (falsche Treffer) zählen nicht – lieber keine Auffahrt als eine falsche.
        const hits = await searchPlaces(config, steps[i], { lat: pass.lat, lon: pass.lon });
        await pause(500);
        const awayKm = (h) => distanceM(h.lat, h.lon, pass.lat, pass.lon) / 1000;
        const hit = hits.find((h) => awayKm(h) <= cfg.maxStartDistanceKm);
        if (!hit) {
          notes.push(hits.length
            ? `${steps[i]}: kein Treffer in Passnähe (nächster ${Math.round(Math.min(...hits.map(awayKm)))} km entfernt) – verworfen.`
            : `${steps[i]}: Ort nicht gefunden.`);
          continue;
        }
        place = { lat: hit.lat, lon: hit.lon, place: steps[i].split(",")[0], countryCode: null };
      } else {
        const target = pointAt(pass, steps[i], cfg.startDistanceKm);
        place = await placeNear(config, target.lat, target.lon);
        if (!place) {
          notes.push(`${label}: kein Ort in der Nähe.`);
          continue;
        }
      }
      const placeKey = `${place.place}|${place.countryCode}`;
      if (usedPlaces.has(placeKey)) continue;
      usedPlaces.add(placeKey);

      let res = await attempt(config, pass, place, cfg);
      // Route führt erst über eine höhere Stelle (anderer Pass): vom Ort am Fuß dieser Auffahrt neu starten
      if (res.partial && !pass.starts) {
        const footPlace = await placeNear(config, res.partial.lat, res.partial.lon);
        const footKey = footPlace ? `${footPlace.place}|${footPlace.countryCode}` : null;
        if (footPlace && !usedPlaces.has(footKey) && distanceM(footPlace.lat, footPlace.lon, res.partial.lat, res.partial.lon) < 6000) {
          usedPlaces.add(footKey);
          const again = await attempt(config, pass, footPlace, cfg);
          if (again.climb) {
            res = again;
            notes.push(`${label} (${place.place}): Route ging über eine höhere Stelle, neu gestartet in ${footPlace.place}.`);
          } else {
            res = { reason: `${res.reason} Neustart in ${footPlace.place}: ${again.reason || 'ebenfalls unvollständig'}` };
          }
        } else {
          res = { reason: `${res.reason} Kein Ort am Fuß gefunden.` };
        }
      }
      if (!res.climb) {
        notes.push(`${label} (${place.place}): ${res.reason} – verworfen.`);
        continue;
      }
      found.push(res.climb);
    }
  } finally {
    CLIMB_DETECTION.flatStopGradientPercent = saved.flat;
  }

  // Doppelte entfernen: Fuß liegt auf der Linie einer längeren Auffahrt (oder fast am selben Punkt)
  found.sort((a, b) => b.lengthM - a.lengthM);
  const kept = [];
  for (const c of found) {
    const dup = kept.find(
      (k) => (pass.starts
        ? distanceM(c.foot.lat, c.foot.lon, k.foot.lat, k.foot.lon) < 300 // festgelegte Startorte: nur identische Auffahrten zusammenfassen
        : overlapShare(c.line, k.line, cfg.sameRoadToleranceM) >= cfg.sameRoadShare)
    );
    if (dup) {
      notes.push(`Von ${c._from}: dieselbe Straße wie die Auffahrt von ${dup._from} – nicht doppelt gespeichert.`);
      continue;
    }
    kept.push(c);
  }

  // Ort, Land, Region je Auffahrt (am Fuß)
  for (const climb of kept) {
    onProgress(`${pass.name}: Ort der Auffahrt …`);
    try {
      const info = await placeInfoAt(config, climb.foot.lat, climb.foot.lon);
      climb.approach = info?.place || null;
      climb.country = info?.countryCode || null;
      climb.countryName = info?.countryName || null;
      climb.region = info?.region || null;
      climb.subRegion = info?.subRegion || null;
    } catch (error) {
      if (error.status === 401 || error.status === 403) throw error;
      notes.push(`Ort der Auffahrt unbekannt (${error.message}).`);
    }
    climb.id = `${pass.slug}@${climb.foot.lat.toFixed(3)},${climb.foot.lon.toFixed(3)}`;
    if (climb.startsAtRouteStart && !pass.starts) notes.push(`${climb.approach || climb._from}: beginnt am Routenstart (${climb._from}) – kann unten länger sein.`);
    delete climb._from;
    await pause(500);
  }
  return { climbs: kept, notes };
}
