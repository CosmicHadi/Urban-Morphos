import { semanticRamp } from './analysis-semantics.js';
import { scientificPalettes } from './academic-symbology.js';
export function variableTier(layer) {
  return layer.group === 'environment'
    ? 3
    : layer.group === 'building-info' && !['height', 'floors', 'use', 'year'].includes(layer.key)
      ? 2
      : 1;
}
export function lockedScientificStyle(layer) {
  return layer.group === 'building-info' || layer.group === 'environment';
}
export function enforceScientificStyles(groups) {
  for (const g of groups)
    for (const l of g.leaves) {
      l.opacity = 100;
      if (g.id === 'text' || l.key === 'caption') l.visible = false;
      if (!lockedScientificStyle(l)) continue;
      if (l.group === 'building-info' && l.key === 'use') continue;
      if (l.ramp?.length)
        l.ramp = [
          ...(l.group === 'environment'
            ? semanticRamp({
                id:
                  {
                    temperature: 'heat',
                    comfort: 'heat',
                    sunhours: 'insolation',
                    radiation: 'solar',
                    sunpath: 'solar',
                    shadow: 'insolation',
                    walkshed: 'isochrones',
                    ndvi: 'green',
                    flood: 'rain',
                    congestion: 'carflow',
                  }[l.key] || l.key,
              })
            : l.key === 'height'
              ? ['#dce8f1', '#adc9df', '#80a9c7', '#5686a5', '#325d79']
              : scientificPalettes.ylgnbu),
        ];
      l.opacity = 100;
    }
  return groups;
}
export function setupAcademicDocks() {
  for (const id of ['source-dialog', 'style-dialog', 'settings-dialog', 'review-dialog']) {
    const original = document.getElementById(id);
    if (!original) continue;
    const sheet = document.createElement('section');
    sheet.id = id;
    sheet.className = 'editorial-drawer';
    sheet.setAttribute('aria-label', id.replace('-dialog', '') + ' evidence sheet');
    while (original.firstChild) sheet.append(original.firstChild);
    Object.defineProperty(sheet, 'open', { get: () => sheet.hasAttribute('open') });
    sheet.close = () => {
      sheet.removeAttribute('open');
      sheet.dispatchEvent(new Event('close'));
    };
    sheet.show = sheet.showModal = () => {
      for (const other of document.querySelectorAll('.editorial-drawer[open]'))
        if (other !== sheet) other.close();
      sheet.setAttribute('open', '');
      sheet.querySelector('button,input,select')?.focus();
    };
    original.replaceWith(sheet);
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') document.querySelector('.editorial-drawer[open]')?.close();
  });
}
