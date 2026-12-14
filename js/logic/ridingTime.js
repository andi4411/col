// Schätzt die Fahrzeit aus dem Höhenprofil der Route.
// Einfaches Modell (Werte in settings.js → RIDING_TIME):
// - Ebene / leichtes Auf und Ab: festes Grundtempo
// - Bergauf: Tempo ergibt sich aus den Höhenmetern pro Stunde (VAM)
//   Beispiel: 800 Hm/h bei 8 % → 800 / 0,08 = 10.000 m/h = 10 km/h
// - Bergab: etwas schneller als in der Ebene
// Das ist eine Schätzung ohne Pausen – keine Messung.

import { RIDING_TIME } from '../settings.js';

export function estimateRidingTime(profile) {
  const t = RIDING_TIME;
  let hours = 0;
  let climbHours = 0;
  for (let i = 1; i < profile.length; i++) {
    const dist = profile[i].dist - profile[i - 1].dist;
    if (dist <= 0) continue;
    const gradient = ((profile[i].ele - profile[i - 1].ele) / dist) * 100;
    let speedKmh;
    if (gradient >= t.climbFromPercent) {
      const climbSpeed = t.climbingVamMPerH / (gradient / 100) / 1000;
      speedKmh = Math.min(t.flatSpeedKmh, climbSpeed);
    } else if (gradient <= t.descentFromPercent) {
      speedKmh = t.descentSpeedKmh;
    } else {
      speedKmh = t.flatSpeedKmh;
    }
    const h = dist / 1000 / speedKmh;
    hours += h;
    if (gradient >= t.climbFromPercent) climbHours += h;
  }
  return { hours, climbHours };
}

// Vergleicht die Schätzung mit der gewünschten Zeit (in Stunden)
export function compareWithWish(estimateHours, wishHours) {
  if (!wishHours) return null;
  const diff = (estimateHours - wishHours) / wishHours;
  const limit = RIDING_TIME.warnPercent / 100;
  if (diff > limit) {
    return { ok: false, text: `Achtung: geschätzt ${formatHours(estimateHours)} – das sind ${formatHours(estimateHours - wishHours)} mehr als deine ${formatHours(wishHours)}.` };
  }
  if (diff < -limit) {
    return { ok: true, text: `Geschätzt ${formatHours(estimateHours)} – du hast ${formatHours(wishHours - estimateHours)} Luft gegenüber deinen ${formatHours(wishHours)}.` };
  }
  return { ok: true, text: `Passt zu deiner Zeit von ${formatHours(wishHours)}.` };
}

export function formatHours(hours) {
  const totalMinutes = Math.round(hours * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}:${String(m).padStart(2, '0')} h`;
}
