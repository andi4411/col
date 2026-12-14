// Stellt den Roadbook-Text zur Region zusammen.
//
// Regel: Alle Fakten über Orte und Pässe stammen wörtlich aus Wikipedia
// (mit Quellenangabe). Die verbindenden Sätze enthalten nur Zahlen, die die App
// selbst aus der Route berechnet hat. Gibt es zu etwas keinen Artikel, steht
// dazu auch nichts – es wird nichts dazuerfunden.

import { findArticleNear } from '../api/wikipedia.js';

const nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// start: { lat, lon, name }, plan: Ergebnis von planRoundTrip
// Ergebnis: { paragraphs: [{ text, sourceIndex? }], sources: [{ title, url }] }
export async function buildRegionText(start, plan) {
  const sources = [];
  const addSource = (article) => {
    let index = sources.findIndex((s) => s.url === article.url);
    if (index === -1) { sources.push({ title: article.title, url: article.url }); index = sources.length - 1; }
    return index;
  };

  const paragraphs = [];
  const ridden = plan.climbs.filter((c) => !c.missing);

  // --- Der Startort / die Region ---
  const startArticle = await findStartArticle(start);
  const placeName = startArticle?.title.replace(/\s*\(.*\)\s*/g, '') || placeLabel(start.name);
  paragraphs.push({
    text: `Start und Ziel: ${placeName}. `
      + `Auf ${nf1.format(plan.distanceM / 1000)} km sammelt die Runde ${nf0.format(plan.ascentM)} Höhenmeter`
      + (ridden.length ? ` und führt über ${ridden.length === 1 ? 'einen gewerteten Anstieg' : `${ridden.length} gewertete Anstiege`}.` : '.'),
  });
  if (startArticle) {
    paragraphs.push({ text: startArticle.extract, sourceIndex: addSource(startArticle) });
  }

  // --- Die Anstiege in Fahrtreihenfolge ---
  for (const climb of ridden) {
    const intro = `Km ${nf1.format(climb.startDistM / 1000)} – ${climb.name || 'Anstieg ohne Namen'} `
      + `(${climb.category.label}): ${nf1.format(climb.lengthM / 1000)} km mit ${nf0.format(climb.gainM)} Höhenmetern, `
      + `im Schnitt ${nf1.format(climb.avgGradient)} %, an der steilsten Stelle ${nf1.format(climb.maxGradient)} %, `
      + `hinauf auf ${nf0.format(climb.topEle)} m.`;
    let article = null;
    if (climb.name) {
      try {
        article = await findArticleNear(climb.name, climb, 3000, 2);
      } catch {
        article = null;
      }
    }
    paragraphs.push(article
      ? { text: `${intro} ${article.extract}`, sourceIndex: addSource(article) }
      : { text: intro });
  }

  return { paragraphs, sources, foundStart: Boolean(startArticle) };
}

// Wikipedia-Artikel zum Startort: Teile des Ortsnamens nacheinander probieren
// (z. B. "Marktstraße 1, Bad Tölz, BY, Deutschland" → "Bad Tölz")
async function findStartArticle(start) {
  const parts = (start.name || '')
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p.length > 2 && !/\d/.test(p) && !/^(Deutschland|Österreich|Schweiz|Italien|Frankreich)$/i.test(p));
  for (const part of parts) {
    try {
      const article = await findArticleNear(part, start, 15000, 4);
      if (article) return article;
    } catch {
      return null;
    }
  }
  return null;
}

function placeLabel(name) {
  return (name || '').split(',')[0].trim() || 'Startpunkt';
}
