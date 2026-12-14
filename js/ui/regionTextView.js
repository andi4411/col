// Zeigt den Roadbook-Text zur Region mit Quellenangaben (Wikipedia, CC BY-SA).

import { buildRegionText } from '../logic/regionText.js';
import { WIKIPEDIA_LICENSE } from '../api/wikipedia.js';

export async function renderRegionText(container, start, plan) {
  container.innerHTML = '<h3 class="roadbook-heading">Das Roadbook</h3><p class="hint">Lade Texte aus Wikipedia …</p>';
  let result;
  try {
    result = await buildRegionText(start, plan);
  } catch (error) {
    container.querySelector('.hint').textContent = `Wikipedia ist gerade nicht erreichbar (${error.message}).`;
    return;
  }

  container.innerHTML = '<h3 class="roadbook-heading">Das Roadbook</h3>';
  for (const paragraph of result.paragraphs) {
    const p = document.createElement('p');
    if (paragraph === result.paragraphs[0]) p.className = 'lead';
    p.textContent = paragraph.text;
    if (paragraph.sourceIndex !== undefined) {
      const sup = document.createElement('sup');
      const link = document.createElement('a');
      link.href = `#quelle-${paragraph.sourceIndex + 1}`;
      link.textContent = `[${paragraph.sourceIndex + 1}]`;
      sup.appendChild(link);
      p.appendChild(sup);
    }
    container.appendChild(p);
  }

  const note = document.createElement('div');
  note.className = 'region-sources';
  if (result.sources.length) {
    const intro = document.createElement('p');
    intro.innerHTML = 'Quellen der Beschreibungen (Auszüge aus der deutschsprachigen Wikipedia, '
      + `Lizenz <a href="${WIKIPEDIA_LICENSE.url}" target="_blank" rel="noopener">${WIKIPEDIA_LICENSE.name}</a>):`;
    const list = document.createElement('ol');
    result.sources.forEach((source, i) => {
      const li = document.createElement('li');
      li.id = `quelle-${i + 1}`;
      const a = document.createElement('a');
      a.href = source.url;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = `Wikipedia: ${source.title}`;
      li.appendChild(a);
      list.appendChild(li);
    });
    note.append(intro, list);
  }
  const own = document.createElement('p');
  own.textContent = 'Zahlen zu Strecke und Anstiegen: von der App aus OpenRouteService-Daten berechnet. '
    + 'Zu Anstiegen ohne passenden Wikipedia-Artikel steht bewusst kein Beschreibungstext.';
  note.appendChild(own);
  container.appendChild(note);
}
