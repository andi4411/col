// Berechnet die Radsport-Kategorie aus Länge und Ø-Steigung.
import { CATEGORIES, NO_CATEGORY } from '../settings.js';

export function climbPoints(lengthM, avgGradientPercent) {
  return lengthM * avgGradientPercent;
}

export function categoryFor(points) {
  return CATEGORIES.find((cat) => points >= cat.minPoints) || NO_CATEGORY;
}

// Rang für Sortierung und Filter: HC = 5, Kat. 1 = 4, … Kat. 4 = 1, ohne = 0
export function categoryRank(category) {
  const index = CATEGORIES.findIndex((cat) => cat.id === category.id);
  return index === -1 ? 0 : CATEGORIES.length - index;
}

export { CATEGORIES, NO_CATEGORY };
