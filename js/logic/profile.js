// Werkzeuge für Höhenprofile: aus Koordinaten [lon, lat, höhe] wird eine
// Liste von Punkten mit zurückgelegter Strecke (Meter) und Höhe (Meter).

const EARTH_RADIUS_M = 6371000;

export function distanceM(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a));
}

// coordinates: [[lon, lat, ele], …]  →  [{ lat, lon, ele, dist }, …]
export function buildProfile(coordinates) {
  const profile = [];
  let total = 0;
  for (let i = 0; i < coordinates.length; i++) {
    const [lon, lat, ele] = coordinates[i];
    if (i > 0) {
      const [prevLon, prevLat] = coordinates[i - 1];
      total += distanceM(prevLat, prevLon, lat, lon);
    }
    profile.push({ lat, lon, ele, dist: total });
  }
  return profile;
}

// Glättet ein Höhenprofil: Die Höhenmodelle (aus Satellitendaten) haben einzelne
// Ausreißer, z. B. an Felswänden oder Brücken. Wir legen alle stepM Meter einen
// Punkt und mitteln die Höhe über windowM Meter. Lage und Strecke bleiben gleich.
export function smoothProfile(profile, stepM, windowM) {
  const total = profile[profile.length - 1].dist;
  if (total <= 0) return profile;

  // 1. Gleichmäßig verteilte Punkte
  const resampled = [];
  let j = 1;
  for (let d = 0; d <= total + 0.001; d += stepM) {
    const dist = Math.min(d, total);
    while (j < profile.length - 1 && profile[j].dist < dist) j++;
    const a = profile[j - 1];
    const b = profile[j];
    const span = b.dist - a.dist;
    const t = span === 0 ? 0 : (dist - a.dist) / span;
    resampled.push({
      lat: a.lat + (b.lat - a.lat) * t,
      lon: a.lon + (b.lon - a.lon) * t,
      ele: a.ele + (b.ele - a.ele) * t,
      dist,
    });
  }
  if (resampled[resampled.length - 1].dist < total) {
    const last = profile[profile.length - 1];
    resampled.push({ ...last });
  }

  // 2. Gleitender Mittelwert der Höhe
  const half = Math.max(1, Math.round(windowM / stepM / 2));
  return resampled.map((point, i) => {
    let sum = 0;
    let count = 0;
    for (let k = Math.max(0, i - half); k <= Math.min(resampled.length - 1, i + half); k++) {
      sum += resampled[k].ele;
      count++;
    }
    return { ...point, ele: sum / count };
  });
}

// Höhe an einer beliebigen Streckenposition (lineare Interpolation zwischen Messpunkten)
export function elevationAt(profile, dist) {
  if (dist <= profile[0].dist) return profile[0].ele;
  for (let i = 1; i < profile.length; i++) {
    if (profile[i].dist >= dist) {
      const a = profile[i - 1];
      const b = profile[i];
      const span = b.dist - a.dist;
      if (span === 0) return b.ele;
      return a.ele + ((b.ele - a.ele) * (dist - a.dist)) / span;
    }
  }
  return profile[profile.length - 1].ele;
}
