// Prüft eine Route auf „Hin und zurück auf derselben Straße“ und vergleicht Routen miteinander.
// Arbeitet nur mit den echten Routenpunkten (gleichmäßig verteilt, z. B. alle 20 m aus smoothRoute).
//
// Doppelt gefahren = ein Punkt liegt (fast) auf einer Stelle, an der man vorher schon war,
// und man fährt dort in die GEGENRICHTUNG. Ausgenommen:
// - Abschnitte, die bis an eine Passhöhe reichen (Sackgassen-Anstieg: zurück geht es nur so)
// - die Ein- und Ausfahrt am Startort (allowedStartRadiusM)

import { ROUTE_PLANNING } from '../settings.js';

const MATCH_RADIUS_M = 30;   // so nah müssen zwei Stellen beieinander liegen
const MIN_GAP_M = 300;       // nur Stellen, die auf der Strecke mindestens so weit zurückliegen
const CELL_M = 40;           // Rastergröße für die schnelle Suche

// points: [{ lat, lon, dist }, …] (gleichmäßig verteilt)
// tops: [{ lat, lon }, …] Passhöhen der Anstiege; start: { lat, lon }
// Ergebnis: { doubledM, stretches: [{ fromM, toM }] }
export function findDoubledStretches(points, tops = [], start = null) {
  if (points.length < 3) return { doubledM: 0, stretches: [] };
  const proj = projector(points[0]);
  const xy = points.map((p) => proj(p));
  const heading = xy.map((_, i) => {
    const a = xy[Math.max(0, i - 1)];
    const b = xy[Math.min(xy.length - 1, i + 1)];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  });

  // 1. Jede Stelle markieren, an der man in Gegenrichtung über eine frühere Stelle fährt
  const grid = new Map();
  const key = (cx, cy) => `${cx},${cy}`;
  const doubled = new Array(points.length).fill(false);
  for (let i = 0; i < points.length; i++) {
    const cx = Math.floor(xy[i].x / CELL_M);
    const cy = Math.floor(xy[i].y / CELL_M);
    search: for (let gx = cx - 1; gx <= cx + 1; gx++) {
      for (let gy = cy - 1; gy <= cy + 1; gy++) {
        for (const j of grid.get(key(gx, gy)) || []) {
          if (points[i].dist - points[j].dist < MIN_GAP_M) continue;
          if (Math.hypot(xy[i].x - xy[j].x, xy[i].y - xy[j].y) > MATCH_RADIUS_M) continue;
          const dot = heading[i].x * heading[j].x + heading[i].y * heading[j].y;
          if (dot < -0.5) { doubled[i] = true; break search; }
        }
      }
    }
    const k = key(cx, cy);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  }

  // 2. Zusammenhängende Abschnitte bilden (kleine Lücken überbrücken)
  const runs = [];
  let runStart = -1;
  let lastHit = -1;
  for (let i = 0; i <= points.length; i++) {
    const hit = i < points.length && doubled[i];
    if (hit) {
      if (runStart === -1) runStart = i;
      lastHit = i;
    } else if (runStart !== -1 && (i === points.length || i - lastHit > 3)) {
      runs.push([runStart, lastHit]);
      runStart = -1;
    }
  }

  // 3. Erlaubte Abschnitte abziehen, kurze ignorieren (Kreisverkehre, Kreuzungen)
  const topXY = tops.map((t) => proj(t));
  const startXY = start ? proj(start) : null;
  const allowedStart = ROUTE_PLANNING.allowedStartRadiusM;
  const stretches = [];
  let doubledM = 0;
  for (const [a, b] of runs) {
    // Sackgassen-Anstieg: der Abschnitt reicht bis (fast) an eine Passhöhe
    let nearTop = false;
    for (let i = a; i <= b && !nearTop; i++) {
      nearTop = topXY.some((t) => Math.hypot(xy[i].x - t.x, xy[i].y - t.y) < 500);
    }
    if (nearTop) continue;
    // Ein-/Ausfahrt am Start nicht mitzählen
    let lengthM = 0;
    for (let i = Math.max(a, 1); i <= b; i++) {
      const nearStart = startXY && Math.hypot(xy[i].x - startXY.x, xy[i].y - startXY.y) < allowedStart;
      if (!nearStart) lengthM += points[i].dist - points[i - 1].dist;
    }
    if (lengthM < ROUTE_PLANNING.ignoreDoubledBelowM) continue;
    stretches.push({ fromM: points[a].dist, toM: points[b].dist });
    doubledM += lengthM;
  }
  return { doubledM, stretches };
}

// Wie ähnlich ist Route A einer früheren Route B? Anteil der Strecke von A, der auf B liegt (0 … 1).
export function similarity(pointsA, pointsB) {
  if (!pointsA.length || !pointsB.length) return 0;
  const proj = projector(pointsB[0]);
  const grid = new Set();
  for (const p of pointsB) {
    const { x, y } = proj(p);
    grid.add(`${Math.floor(x / CELL_M)},${Math.floor(y / CELL_M)}`);
  }
  let shared = 0;
  for (const p of pointsA) {
    const { x, y } = proj(p);
    const cx = Math.floor(x / CELL_M);
    const cy = Math.floor(y / CELL_M);
    let found = false;
    for (let gx = cx - 1; gx <= cx + 1 && !found; gx++) {
      for (let gy = cy - 1; gy <= cy + 1 && !found; gy++) found = grid.has(`${gx},${gy}`);
    }
    if (found) shared++;
  }
  return shared / pointsA.length;
}

// Flache Näherung: Grad → Meter um einen Bezugspunkt (genau genug für ein paar 100 km)
function projector(origin) {
  const mLat = 111320;
  const mLon = 111320 * Math.cos((origin.lat * Math.PI) / 180);
  return (p) => ({ x: (p.lon - origin.lon) * mLon, y: (p.lat - origin.lat) * mLat });
}
