// Plant eine Rundtour: Start → gewählte Anstiege → Start.
//
// 1. Reihenfolge: Die Anstiege werden nach ihrer Himmelsrichtung vom Start aus
//    sortiert (wie auf einem Ziffernblatt). So entsteht eine Schleife ohne
//    Kreuz-und-quer-Fahrten. Beide Richtungen (im/gegen den Uhrzeigersinn)
//    werden berechnet, die passendere gewinnt.
// 2. Jeder Anstieg bekommt zwei Wegpunkte: Fuß und Passhöhe. So wird er genau
//    von der Seite gefahren, die in der Liste steht.
// 3. Ist die Route zu kurz, wird auf der längsten Verbindungsstrecke ein Umweg
//    eingebaut (ein zusätzlicher Wegpunkt seitlich davon) und neu berechnet.
// 4. Ist sie zu lang, kann die App nichts weglassen, ohne Anstiege zu streichen –
//    sie sagt dann ehrlich, wie lang die Route ist.
// 5. Ohne Anstiege (flache Etappe) erzeugt OpenRouteService selbst eine Rundtour ab dem
//    Start (Option round_trip, verschiedene Zufallszahlen = verschiedene Runden).
//
// Auswahl unter mehreren berechneten Kandidaten: möglichst nah an der Wunschdistanz und
// möglichst OHNE Stücke, die auf derselben Straße hin und zurück gefahren werden
// (Sackgassen-Anstiege und die Ein-/Ausfahrt am Start ausgenommen, siehe overlap.js).
// „Andere Route“ (options.variant > 0): Routen, die schon gezeigt wurden
// (options.previousRoutes), zählen nicht – gesucht wird eine deutlich andere Variante.
// Alle Strecken und Höhen kommen von OpenRouteService – nichts wird erfunden.

import { ROUTE_PLANNING, BIKE_TYPES, DEFAULT_BIKE_TYPE, CLIMB_DETECTION, CLIMB_SIDES } from '../settings.js';
import { routeWithElevation } from '../api/ors.js';
import { buildProfile, distanceM } from './profile.js';
import { surfaceStats } from './surface.js';
import { smoothRoute, climbSegmentEndingAt, measureClimb } from './climbs.js';
import { categoryFor } from './categories.js';
import { estimateRidingTime } from './ridingTime.js';
import { findDoubledStretches, similarity } from './overlap.js';

const DETOUR_NOTE = 'Um näher an deine Wunschdistanz zu kommen, enthält die Route einen Umweg.';

// bikeType: 'road' (Rennrad) oder 'gravel' – bestimmt das Routing-Profil (BIKE_TYPES in settings.js)
// options: { variant: 0, 1, 2 … (wie oft schon geplant), previousRoutes: [coordinates, …] }
export async function planRoundTrip(config, start, climbs, wishDistanceKm, bikeType = DEFAULT_BIKE_TYPE, onProgress = () => {}, options = {}) {
  const bike = BIKE_TYPES[bikeType] || BIKE_TYPES[DEFAULT_BIKE_TYPE];
  const variant = options.variant || 0;
  const ctx = {
    config,
    start,
    bike,
    wishM: wishDistanceKm * 1000,
    tolerance: ROUTE_PLANNING.tolerancePercent / 100,
    tops: climbs.map((c) => ({ lat: c.lat, lon: c.lon })),
    previous: (options.previousRoutes || []).map((coords) => smoothRoute(buildProfile(coords))),
  };

  const candidates = climbs.length === 0
    ? await planFlatLoop(ctx, variant, onProgress)
    : await planClimbLoop(ctx, climbs, variant, onProgress);
  if (candidates.length === 0) throw new Error('Der Routing-Dienst hat keine passende Rundtour geliefert.');
  const { best, isNew } = choose(ctx, candidates);
  // --- Ergebnis auswerten ---
  const { profile, rawProfile, route } = best;
  const routeClimbs = locateClimbsOnRoute(profile, best.order);
  const distanceMeters = route.distanceM;
  const detourNote = best.detour ? DETOUR_NOTE : null;
  // Unbefestigte Stücke auf der ganzen Runde (Schotter, Erde … laut OpenStreetMap)
  const unpavedM = surfaceStats(rawProfile, route.extras).unpavedM;

  return {
    coordinates: route.coordinates,
    profile,
    distanceM: distanceMeters,
    ascentM: totalAscent(profile),
    climbs: routeClimbs,
    ridingTime: estimateRidingTime(profile),
    distanceVerdict: verdict(ctx, distanceMeters, wishDistanceKm, { flat: climbs.length === 0, detourNote }),
    detourNote,
    unpavedM,
    bikeType,
    waypoints: best.anchors,
    flat: climbs.length === 0,
    doubledM: Math.round(best.doubled.doubledM),
    variant,
    variantNote: variant > 0 && !isNew
      ? 'Eine deutlich andere Route ließ sich nicht finden – das ist die beste verbleibende Variante.'
      : null,
  };
}

// ---------- Mit Anstiegen: Wegpunkte an Fuß und Passhöhe, ggf. Umweg ----------
async function planClimbLoop(ctx, climbs, variant, onProgress) {
  const { config, start, bike, wishM, tolerance } = ctx;
  const all = [];

  // 1. Reihenfolge: beide Umlaufrichtungen
  const clockwise = [...climbs].sort((a, b) => bearing(start, a) - bearing(start, b));
  const orders = climbs.length > 1 ? [clockwise, [...clockwise].reverse()] : [clockwise];
  const bases = [];
  let lastError = null;
  for (let i = 0; i < orders.length; i++) {
    onProgress(`Berechne Rundtour, Richtung ${i + 1} von ${orders.length} …`);
    const anchors = buildAnchors(start, orders[i]);
    try {
      const route = await routeWithElevation(config, anchors.map((a) => a.point), bike.orsProfile);
      const candidate = evaluate(ctx, route, { order: orders[i], anchors });
      bases.push(candidate);
      all.push(candidate);
    } catch (error) {
      lastError = error;
    }
  }
  if (bases.length === 0) throw lastError || new Error('Keine Route gefunden.');
  if (all.some((c) => isGood(ctx, c))) return all;

  // 2. Umweg / andere Linienführung: Wegpunkt seitlich einer Verbindungsstrecke.
  //    Ausgangsroute: die beste Richtung – bei „Andere Route“ abwechselnd auch die andere.
  bases.sort((a, b) => a.cost - b.cost);
  const base = bases[variant % bases.length];
  const shortfall = wishM - base.route.distanceM;
  // Zu kurz → um die fehlende Strecke verlängern; sonst nur leicht umlenken (für eine andere Variante)
  const wanted = shortfall > wishM * tolerance ? shortfall : Math.max(1500, wishM * 0.04);
  const options = detourOptions(base.anchors, variant);
  let optionIndex = 0;
  let requested = wanted;
  let resized = false;
  for (let attempt = 1; attempt <= ROUTE_PLANNING.maxExtendAttempts && optionIndex < options.length; attempt++) {
    onProgress(shortfall > wishM * tolerance
      ? `Route ist ${km(base.route.distanceM)} lang – suche einen Umweg (Versuch ${attempt} von ${ROUTE_PLANNING.maxExtendAttempts}) …`
      : `Suche eine andere Linienführung (Versuch ${attempt} von ${ROUTE_PLANNING.maxExtendAttempts}) …`);
    const anchors = insertDetour(base, options[optionIndex], requested);
    let candidate = null;
    if (anchors) {
      try {
        const route = await routeWithElevation(config, anchors.map((a) => a.point), bike.orsProfile);
        candidate = evaluate(ctx, route, { order: base.order, anchors, detour: true });
        all.push(candidate);
      } catch { /* Umweg-Punkt nicht erreichbar → nächste Möglichkeit */ }
    }
    if (candidate && isGood(ctx, candidate)) break;

    const added = candidate ? candidate.route.distanceM - base.route.distanceM : 0;
    const doubledTooMuch = candidate && candidate.doubled.doubledM >= ROUTE_PLANNING.noteDoubledFromM;
    if (!candidate || doubledTooMuch || resized || added <= 0 || (candidate && !candidate.isNew)) {
      // andere Stelle/Seite probieren
      optionIndex++;
      requested = wanted;
      resized = false;
    } else {
      // gleiche Stelle, Größe nachregeln: war der Umweg zu lang, wird er kleiner – sonst größer
      requested = Math.max(1000, requested * (wanted / added));
      resized = true;
    }
  }

  // 3. Reparatur: Fährt die beste Route irgendwo dieselbe Straße hin und zurück, wird das gezielt
  //    behoben (der Reihe nach, je Kandidat):
  //    a) Umweg-Punkt auf einer Sackgasse → an die Abzweigung verlegen
  //    b) Rückweg neu berechnen und dabei die schon gefahrene Straße meiden (avoid_polygons)
  //    c) Hin- und Rückweg mit seitlichen Wegpunkten auseinanderziehen
  for (let attempt = 1; attempt <= ROUTE_PLANNING.maxRepairAttempts; attempt++) {
    if (all.some((c) => isGood(ctx, c))) break;
    const target = [...all]
      .filter((c) => c.doubled.doubledM >= ROUTE_PLANNING.noteDoubledFromM && c.route.wayPoints && !c.repairDone)
      .sort((a, b) => (b.isNew - a.isNew) || (a.cost - b.cost))[0];
    if (!target) break;
    onProgress(`Route fährt ${km(target.doubled.doubledM)} hin und zurück – suche einen Rundweg (Versuch ${attempt} von ${ROUTE_PLANNING.maxRepairAttempts}) …`);
    target.repairTry = (target.repairTry || 0) + 1;
    const step = target.repairTry - 1;
    try {
      let candidate = null;
      const spur = step === 0 ? spurFixAnchors(target) : null;
      if (spur) {
        candidate = evaluate(ctx, await routeWithElevation(config, spur.map((a) => a.point), bike.orsProfile),
          { order: target.order, anchors: spur, detour: true });
      } else if (step <= 1 && !target.avoidTried) {
        target.avoidTried = true;
        candidate = await avoidRepair(ctx, target);
      }
      if (!candidate) {
        const anchors = repairAnchors(ctx, target, step + variant);
        if (anchors) {
          candidate = evaluate(ctx, await routeWithElevation(config, anchors.map((a) => a.point), bike.orsProfile),
            { order: target.order, anchors, detour: true });
        }
      }
      if (candidate) all.push(candidate);
      if (target.repairTry >= 3) target.repairDone = true;
    } catch { /* Wegpunkt nicht erreichbar → nächster Versuch */ }
  }
  return all;
}

// b) Route bis zum Beginn des doppelten Stücks behalten, den Rest neu berechnen – dabei die
//    schon gefahrenen Straßen (schmale Rechtecke entlang des Stücks) meiden.
async function avoidRepair(ctx, candidate) {
  const { route, profile, rawProfile, anchors } = candidate;
  const wp = route.wayPoints;
  const stretch = [...candidate.doubled.stretches].sort((a, b) => (b.toM - b.fromM) - (a.toM - a.fromM))[0];
  if (!stretch || !wp) return null;

  // Ab welchem Wegpunkt neu rechnen? Am Anfang des Abschnitts, in dem das doppelte Stück beginnt
  const rawIndex = Math.max(0, rawProfile.findIndex((q) => q.dist >= stretch.fromM));
  let leg = wp.findIndex((w) => w >= rawIndex);
  if (leg < 1) return null;
  const splitAt = leg - 1;               // dieser Wegpunkt bleibt, ab hier neu
  const cutIndex = wp[splitAt];
  const cutDist = rawProfile[cutIndex].dist;
  if (anchors.length - splitAt < 2) return null;

  // Zu meidende Stellen: alle doppelten Stücke hinter dem Schnitt – aber nicht in der Nähe
  // von Start und Wegpunkten (die müssen erreichbar bleiben)
  const keepFree = anchors.slice(splitAt).map((a) => a.point);
  const polygons = [];
  for (const s of candidate.doubled.stretches.filter((x) => x.fromM >= cutDist - 1)) {
    const pts = profile.filter((p) => p.dist >= s.fromM + 300 && p.dist <= s.toM - 300
      && distanceM(p.lat, p.lon, ctx.start.lat, ctx.start.lon) > ROUTE_PLANNING.allowedStartRadiusM
      && keepFree.every((k) => distanceM(p.lat, p.lon, k.lat, k.lon) > 400));
    polygons.push(...corridorQuads(pts));
  }
  if (polygons.length === 0) return null;

  const rest = await routeWithElevation(ctx.config, anchors.slice(splitAt).map((a) => a.point), ctx.bike.orsProfile, {
    avoidPolygons: { type: 'MultiPolygon', coordinates: polygons },
  });
  const joined = joinRoutes(route, cutIndex, cutDist, rest, splitAt);
  return evaluate(ctx, joined, { order: candidate.order, anchors, detour: candidate.detour });
}

// Schmale Rechtecke (je ~200 m lang, ±80 m breit) entlang gleichmäßig verteilter Punkte.
// Viele kleine Rechtecke statt eines langen Schlauchs: bleiben auch in Kurven gültige Polygone.
function corridorQuads(points, halfWidthM = 80, chunk = 10) {
  const quads = [];
  for (let i = 0; i + 1 < points.length; i += chunk) {
    const a = points[i];
    const b = points[Math.min(points.length - 1, i + chunk)];
    if (distanceM(a.lat, a.lon, b.lat, b.lon) > 400) continue; // Lücke (z. B. Startbereich ausgespart)
    const mLat = 111320;
    const mLon = 111320 * Math.cos((a.lat * Math.PI) / 180);
    const dx = (b.lon - a.lon) * mLon;
    const dy = (b.lat - a.lat) * mLat;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const ext = 30; // etwas über die Enden hinaus, damit sich die Rechtecke überlappen
    const corner = (p, along, side) => [
      p.lon + (ux * along - uy * side) / mLon,
      p.lat + (uy * along + ux * side) / mLat,
    ];
    const ring = [
      corner(a, -ext, halfWidthM), corner(b, ext, halfWidthM),
      corner(b, ext, -halfWidthM), corner(a, -ext, -halfWidthM),
    ];
    ring.push(ring[0]);
    quads.push([ring]);
  }
  return quads;
}

// Setzt zwei ORS-Routen zusammen: route bis Punkt cutIndex, danach rest (beginnt an diesem Punkt)
function joinRoutes(route, cutIndex, cutDist, rest, splitAt) {
  const coordinates = route.coordinates.slice(0, cutIndex + 1).concat(rest.coordinates.slice(1));
  const joinExtra = (a, b) => {
    if (!a || !b) return null;
    const first = a.filter(([from]) => from < cutIndex).map(([from, to, code]) => [from, Math.min(to, cutIndex), code]);
    return first.concat(b.map(([from, to, code]) => [from + cutIndex, to + cutIndex, code]));
  };
  return {
    coordinates,
    distanceM: cutDist + rest.distanceM,
    wayPoints: route.wayPoints.slice(0, splitAt + 1).concat((rest.wayPoints || []).slice(1).map((w) => w + cutIndex)),
    extras: {
      surface: joinExtra(route.extras.surface, rest.extras.surface),
      waytype: joinExtra(route.extras.waytype, rest.extras.waytype),
    },
  };
}

// a) Ein Umweg-Punkt liegt auf einer Sackgasse (die Route wendet dort) → an die Abzweigung verlegen
function spurFixAnchors(candidate) {
  const stretch = [...candidate.doubled.stretches].sort((a, b) => (b.toM - b.fromM) - (a.toM - a.fromM))[0];
  const { profile, rawProfile, route, anchors } = candidate;
  if (!stretch || !route.wayPoints) return null;
  const spurAt = anchors.findIndex((a, j) => a.kind === 'detour'
    && Math.abs(rawProfile[route.wayPoints[j]].dist - stretch.fromM) < 400);
  if (spurAt === -1) return null;
  const junction = profile.find((q) => q.dist >= stretch.toM) || profile[profile.length - 1];
  const newAnchors = [...anchors];
  newAnchors[spurAt] = { kind: 'detour', point: { lat: junction.lat, lon: junction.lon, snapRadiusM: 300 } };
  return newAnchors;
}

// Wegpunkt seitlich neben dem längsten doppelt gefahrenen Stück (auf dem Rückweg eingefügt).
// k: 0, 1, 2 … wählt Seite und Abstand (abwechselnd links/rechts, dann weiter weg).
function repairAnchors(ctx, candidate, k) {
  const stretch = [...candidate.doubled.stretches].sort((a, b) => (b.toM - b.fromM) - (a.toM - a.fromM))[0];
  if (!stretch) return null;
  const { profile, route, anchors } = candidate;

  // Hin- und Rückweg auseinanderziehen. Die Mitte des doppelten Stücks wird zweimal
  // befahren (hin und zurück). Variante A: Hinweg zur einen Seite, Rückweg zur anderen
  // (ergibt eine echte Schleife). Variante B: nur der Rückweg wird seitlich umgelenkt.
  const lengthM = stretch.toM - stretch.fromM;
  const midM = (stretch.fromM + stretch.toM) / 2;
  const iLater = Math.max(1, profile.findIndex((p) => p.dist >= midM));
  const p = profile[iLater];
  // dieselbe Stelle auf dem Hinweg
  let iEarlier = -1;
  for (let i = 0; i < profile.length && profile[i].dist < stretch.fromM - 300; i++) {
    if (distanceM(profile[i].lat, profile[i].lon, p.lat, p.lon) < 40) { iEarlier = i; break; }
  }

  const shortfall = Math.max(0, ctx.wishM - route.distanceM);
  const sideOf = k % 2 === 0 ? 1 : -1;
  const split = iEarlier !== -1 && Math.floor(k / 2) % 2 === 0;
  const newAnchors = [...anchors];
  if (split) {
    const offset = Math.min(8000, Math.max(1500, lengthM * 0.3 + shortfall / 4));
    // erst den späteren Wegpunkt einfügen, damit der Index des früheren stimmt
    insertVia(newAnchors, candidate, iLater, offsetPoint(profile, iLater, -sideOf * offset));
    insertVia(newAnchors, candidate, iEarlier, offsetPoint(profile, iEarlier, sideOf * offset));
  } else {
    const offset = Math.min(10000, Math.max(1500, lengthM * 0.5 + shortfall / 3));
    insertVia(newAnchors, candidate, iLater, offsetPoint(profile, iLater, sideOf * offset));
  }
  return newAnchors;
}

// Punkt senkrecht zur Fahrtrichtung an Profilstelle i versetzt (offset in Metern, Vorzeichen = Seite)
function offsetPoint(profile, i, offset) {
  const p = profile[i];
  const a = profile[Math.max(0, i - 10)];
  const b = profile[Math.min(profile.length - 1, i + 10)];
  const mLat = 111320;
  const mLon = 111320 * Math.cos((p.lat * Math.PI) / 180);
  const dx = (b.lon - a.lon) * mLon;
  const dy = (b.lat - a.lat) * mLat;
  const len = Math.hypot(dx, dy) || 1;
  return {
    lat: p.lat + ((dx / len) * offset) / mLat,
    lon: p.lon + ((-dy / len) * offset) / mLon,
    snapRadiusM: -1,
  };
}

// Fügt einen Umweg-Punkt in den Abschnitt (zwischen zwei Wegpunkten) ein, in dem Profilstelle i liegt
function insertVia(anchors, candidate, i, point) {
  const { profile, rawProfile, route } = candidate;
  const rawIndex = Math.max(0, rawProfile.findIndex((q) => q.dist >= profile[i].dist));
  let leg = route.wayPoints.findIndex((w) => w >= rawIndex);
  if (leg < 1) leg = 1;
  if (leg >= candidate.anchors.length) leg = candidate.anchors.length - 1;
  // Bereits eingefügte Punkte hinter diesem Abschnitt verschieben den Index nicht (wir fügen von hinten ein)
  anchors.splice(leg, 0, { kind: 'detour', point });
}

// ---------- Ohne Anstiege: Rundtour-Funktion von OpenRouteService ----------
async function planFlatLoop(ctx, variant, onProgress) {
  const { config, start, bike, wishM } = ctx;
  const all = [];
  let seed = variant * 10 + 1;  // jede Variante startet bei anderen Zufallszahlen
  let lengthM = wishM;
  let resized = false;
  for (let attempt = 1; attempt <= ROUTE_PLANNING.maxFlatAttempts; attempt++) {
    onProgress(`Berechne eine Runde ohne Anstiege (Versuch ${attempt} von ${ROUTE_PLANNING.maxFlatAttempts}) …`);
    let candidate = null;
    try {
      const route = await routeWithElevation(config, [start], bike.orsProfile, {
        roundTrip: { lengthM, points: 3 + (seed % 3), seed },
      });
      candidate = evaluate(ctx, route, { order: [], anchors: [{ kind: 'start', point: start }], seed });
      all.push(candidate);
    } catch { /* diese Zufallszahl liefert keine Runde → nächste */ }
    if (candidate && isGood(ctx, candidate)) break;

    const lengthOff = candidate && Math.abs(candidate.route.distanceM - wishM) > wishM * ctx.tolerance;
    const doubledTooMuch = candidate && candidate.doubled.doubledM >= ROUTE_PLANNING.noteDoubledFromM;
    if (candidate && lengthOff && !resized && !doubledTooMuch && candidate.isNew) {
      // gleiche Runde, Länge nachregeln (ORS trifft die gewünschte Länge nur ungefähr)
      lengthM = lengthM * (wishM / candidate.route.distanceM);
      resized = true;
    } else {
      seed++;
      lengthM = wishM;
      resized = false;
    }
  }
  return all;
}

// ---------- Kandidaten bewerten und auswählen ----------
function evaluate(ctx, route, extra) {
  const rawProfile = buildProfile(route.coordinates);
  const profile = smoothRoute(rawProfile);
  const doubled = findDoubledStretches(profile, ctx.tops, ctx.start);
  const maxSim = ctx.previous.reduce((m, prev) => Math.max(m, similarity(profile, prev)), 0);
  // Jeder gewählte Anstieg muss auf der Route als Anstieg erkennbar sein – sonst ist der Kandidat unbrauchbar
  const missing = locateClimbsOnRoute(profile, extra.order || []).filter((c) => c.missing).length;
  const cost = Math.abs(route.distanceM - ctx.wishM) + ROUTE_PLANNING.doubledPenalty * doubled.doubledM
    + missing * ctx.wishM;
  return { ...extra, route, rawProfile, profile, doubled, cost, missing, isNew: maxSim <= ROUTE_PLANNING.maxSimilarity };
}

// Gut genug, um aufzuhören: Länge passt, kaum Doppelungen, alle Anstiege drin und (bei „Andere Route“) wirklich neu
function isGood(ctx, c) {
  return c.missing === 0
    && Math.abs(c.route.distanceM - ctx.wishM) <= ctx.wishM * ctx.tolerance
    && c.doubled.doubledM < ROUTE_PLANNING.noteDoubledFromM
    && c.isNew;
}

// Bevorzugt neue Varianten – aber nur, wenn sie nicht deutlich schlechter sind als die beste Route
function choose(ctx, candidates) {
  const byCost = (a, b) => a.cost - b.cost;
  const bestAll = [...candidates].sort(byCost)[0];
  const fresh = candidates.filter((c) => c.isNew).sort(byCost);
  const margin = ctx.wishM * (ROUTE_PLANNING.maxVariantWorsePercent / 100);
  if (fresh.length && fresh[0].cost <= bestAll.cost + margin) return { best: fresh[0], isNew: true };
  return { best: bestAll, isNew: bestAll.isNew };
}

function verdict(ctx, distanceMeters, wishDistanceKm, { flat, detourNote }) {
  const { wishM, tolerance } = ctx;
  if (Math.abs(distanceMeters - wishM) <= wishM * tolerance) {
    return { ok: true, text: `Passt: ${km(distanceMeters)} bei Wunsch ${wishDistanceKm} km.` };
  }
  if (flat) {
    return {
      ok: false,
      text: `Die Runde ist ${km(distanceMeters)} lang – ${km(Math.abs(distanceMeters - wishM))} ${distanceMeters > wishM ? 'mehr' : 'weniger'} als gewünscht. Eine genauer passende Runde ließ sich nicht finden; „Andere Route“ probiert weitere Varianten.`,
    };
  }
  if (distanceMeters > wishM) {
    return {
      ok: false,
      text: detourNote
        ? `Die Route ist ${km(distanceMeters)} lang – ${km(distanceMeters - wishM)} mehr als gewünscht. Ein genauer passender Umweg ließ sich nicht finden.`
        : `Die Route ist ${km(distanceMeters)} lang – ${km(distanceMeters - wishM)} mehr als gewünscht. Kürzer geht es nur, wenn du Anstiege abwählst.`,
    };
  }
  return {
    ok: false,
    text: `Die Route ist nur ${km(distanceMeters)} lang – ${km(wishM - distanceMeters)} weniger als gewünscht. Ein passender Umweg ließ sich nicht finden; wähle ggf. weitere Anstiege dazu.`,
  };
}

// Wegpunkte: Start, je Anstieg Fuß + Passhöhe, Start
function buildAnchors(start, orderedClimbs) {
  const anchors = [{ kind: 'start', point: { lat: start.lat, lon: start.lon } }];
  for (const climb of orderedClimbs) {
    if (ROUTE_PLANNING.rideListedSide && climb.line?.length > 1) {
      const [lat, lon] = climb.line[0];
      anchors.push({ kind: 'foot', climbId: climb.id, point: { lat, lon } });
    }
    anchors.push({ kind: 'top', climbId: climb.id, point: { lat: climb.lat, lon: climb.lon } });
  }
  anchors.push({ kind: 'start', point: { lat: start.lat, lon: start.lon } });
  return anchors;
}

// Mögliche Stellen für einen Umweg: Verbindungsstrecken (nicht Fuß → Passhöhe), die
// längsten zuerst, je zwei Seiten und drei Positionen entlang der Strecke.
// Bei „Andere Route“ wird die Liste verschoben, damit eine andere Stelle zuerst drankommt.
function detourOptions(anchors, variant) {
  const legs = [];
  for (let i = 1; i < anchors.length; i++) {
    const isClimbItself = anchors[i].kind === 'top' && anchors[i - 1].kind === 'foot';
    if (!isClimbItself) legs.push({ leg: i, len: air(anchors[i - 1].point, anchors[i].point) });
  }
  legs.sort((a, b) => b.len - a.len);
  const options = [];
  for (const position of [0.5, 0.35, 0.65]) {
    for (const { leg } of legs.slice(0, 3)) {
      for (const side of [0, 1]) options.push({ leg, side, position });
    }
  }
  const shift = (variant * 3) % Math.max(1, options.length);
  return [...options.slice(shift), ...options.slice(0, shift)];
}

// Fügt einen Umweg-Wegpunkt seitlich der gewählten Verbindungsstrecke ein.
// option: { leg (Index des Ziel-Wegpunkts), side (0 = vom Start weg, 1 = zum Start hin), position (0…1) }
function insertDetour(plan, option, extraRoadM) {
  const { anchors, route } = plan;

  // Verhältnis Straße zu Luftlinie dieser Route (Straßen sind kurviger als Luftlinie)
  let airTotal = 0;
  for (let i = 1; i < anchors.length; i++) airTotal += air(anchors[i - 1].point, anchors[i].point);
  const roadFactor = airTotal > 0 ? Math.max(1.1, route.distanceM / airTotal) : 1.3;

  const bestLeg = option.leg;
  const bestLen = air(anchors[bestLeg - 1].point, anchors[bestLeg].point);
  const a = anchors[bestLeg - 1].point;
  const b = anchors[bestLeg].point;
  const start = anchors[0].point;

  // Aus einer geraden Strecke L wird ein Dreieck mit Spitze im Abstand d:
  // 2·√((L/2)² + d²) = L + E  →  d = √(((L+E)/2)² − (L/2)²)
  const L = Math.max(bestLen, 200);
  const extraAir = extraRoadM / roadFactor;
  const d = Math.sqrt(((L + extraAir) / 2) ** 2 - (L / 2) ** 2);

  // Punkt auf der Strecke (Mitte oder etwas versetzt), dann senkrecht dazu um d verschieben
  const t = option.position;
  const mid = { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t };
  const mPerDegLat = 111320;
  const mPerDegLon = 111320 * Math.cos((mid.lat * Math.PI) / 180);
  const dx = (b.lon - a.lon) * mPerDegLon;
  const dy = (b.lat - a.lat) * mPerDegLat;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const candidates = [1, -1].map((sign) => ({
    lat: mid.lat + (sign * ny * d) / mPerDegLat,
    lon: mid.lon + (sign * nx * d) / mPerDegLon,
  }));
  // Seite 0 = weiter vom Start weg (Schleife wird größer, statt sich selbst zu kreuzen)
  candidates.sort((p, q) => air(start, q) - air(start, p));
  const detour = candidates[option.side];

  const newAnchors = [...anchors];
  newAnchors.splice(bestLeg, 0, {
    kind: 'detour',
    // -1: an der nächsten Straße einrasten, egal wie weit entfernt
    point: { lat: detour.lat, lon: detour.lon, snapRadiusM: -1 },
  });
  return newAnchors;
}

// Sucht jeden gewählten Anstieg auf der fertigen Route und misst ihn dort neu –
// so stimmen die Zahlen genau mit der Strecke überein, die man fährt.
export function locateClimbsOnRoute(profile, orderedClimbs) {
  const found = [];
  for (const climb of orderedClimbs) {
    let nearestIndex = -1;
    let nearestDist = Infinity;
    for (let i = 0; i < profile.length; i++) {
      const d = distanceM(profile[i].lat, profile[i].lon, climb.lat, climb.lon);
      if (d < nearestDist) { nearestDist = d; nearestIndex = i; }
    }
    const base = {
      id: climb.id,
      number: climb.number,
      name: climb.name,
      quaeldichId: climb.quaeldichId,
      lat: climb.lat,
      lon: climb.lon,
      // andere Auffahrt gewählt (climbSides.js): ganze Auffahrt vom Tal messen, wie bei der Auswahl
      wholeAscent: Boolean(climb.wholeAscent || climb.sideIndex > 0),
      sideLabel: climb.sideLabel ?? null,
      // fester Startpunkt aus der eigenen Liste (climbSides.js): dort beginnt der Anstieg auch auf der Runde
      fixedFoot: climb.fixedFoot ?? (climb.startSource === 'list' ? climb.line?.[0]?.slice(0, 2) : null) ?? null,
    };
    if (nearestIndex === -1 || nearestDist > 300) {
      found.push({ ...base, missing: true, category: climb.category });
      continue;
    }
    let segment = base.wholeAscent ? wholeAscentSegment(profile, nearestIndex) : climbSegmentEndingAt(profile, nearestIndex);
    if (base.fixedFoot) segment = withFixedFoot(profile, segment, base.fixedFoot);
    const stats = measureClimb(profile, segment);
    if (!stats) {
      found.push({ ...base, missing: true, category: climb.category });
      continue;
    }
    found.push({ ...base, ...stats, category: categoryFor(stats.points) });
  }
  // In Fahrtreihenfolge
  return found.sort((x, y) => (x.endDistM ?? Infinity) - (y.endDistM ?? Infinity));
}

// Summe aller Anstiege im geglätteten Profil
function totalAscent(profile) {
  let sum = 0;
  for (let i = 1; i < profile.length; i++) {
    const diff = profile[i].ele - profile[i - 1].ele;
    if (diff > 0) sum += diff;
  }
  return Math.round(sum);
}

// Himmelsrichtung vom Start zum Punkt (0° = Nord, im Uhrzeigersinn)
function bearing(from, to) {
  const toRad = (x) => (x * Math.PI) / 180;
  const y = Math.sin(toRad(to.lon - from.lon)) * Math.cos(toRad(to.lat));
  const x = Math.cos(toRad(from.lat)) * Math.sin(toRad(to.lat))
    - Math.sin(toRad(from.lat)) * Math.cos(toRad(to.lat)) * Math.cos(toRad(to.lon - from.lon));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

const air = (p, q) => distanceM(p.lat, p.lon, q.lat, q.lon);
const km = (m) => `${(m / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} km`;

// Ganze Auffahrt vom Tal (wie bei „andere Auffahrten“): mehr Gegengefälle erlaubt, keine Flach-Stopps
function wholeAscentSegment(profile, nearIndex) {
  const savedDip = CLIMB_DETECTION.dipToleranceM;
  CLIMB_DETECTION.dipToleranceM = CLIMB_SIDES.dipToleranceM;
  try {
    return climbSegmentEndingAt(profile, nearIndex, { ignoreDips: true });
  } finally {
    CLIMB_DETECTION.dipToleranceM = savedDip;
  }
}

// Anstieg mit festem Startpunkt (eigene Liste): Fuß = Routenpunkt am nächsten zu diesem Punkt vor dem Gipfel,
// wenn die Runde dort (≤ 150 m) vorbeiführt; sonst bleibt der gemessene Fuß.
function withFixedFoot(profile, segment, [lat, lon]) {
  let best = -1;
  let bestDist = 150;
  const fromDist = profile[segment.endIndex].dist - 30000; // nur die letzten 30 km vor dem Gipfel (Runde kann woanders vorbeiführen)
  for (let i = 0; i < segment.endIndex; i++) {
    if (profile[i].dist < fromDist) continue;
    const d = distanceM(profile[i].lat, profile[i].lon, lat, lon);
    if (d < bestDist) { bestDist = d; best = i; }
  }
  if (best < 0) return segment;
  return { ...segment, startIndex: best, start: profile[best] };
}
