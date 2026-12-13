import test from 'node:test';
import assert from 'node:assert/strict';
import {
  researchSections,
  researchRoute,
  contextScopes,
  diagramSection,
  layerInSection,
  ratioInSection,
} from '../web/research-navigation.js';
import { contextCategories } from '../web/context-catalogue.js';
import { diagramPresets } from '../web/site-insights.js';
import { placeGroundMask } from '../web/map-visibility.js';
test('five research sections preserve all context tools exactly once and every diagram has a home', () => {
  assert.deepEqual(
    researchSections.map((s) => s.name),
    ['Study Setup', 'Urban Form', 'Access & Activity', 'Environment', 'Compare'],
  );
  const old = contextCategories.flatMap((c) => c.tools.map((t) => t[0])),
    next = Object.values(contextScopes).flat();
  assert.deepEqual(next.slice().sort(), old.slice().sort());
  assert.equal(new Set(next).size, next.length);
  for (const [id] of diagramPresets)
    assert(['form', 'access', 'environment'].includes(diagramSection(id)));
  assert.equal(researchRoute('environment', 'street').program, 'street');
  assert.equal(researchRoute('comparison').target, 'compare');
});
test('layer and ratio scopes retain data while separating subject controls', () => {
  assert(layerInSection('setup', { group: 'building' }));
  assert(layerInSection('form', { group: 'building-info' }));
  assert(layerInSection('access', { group: 'traffic' }));
  assert(!layerInSection('form', { group: 'traffic' }));
  assert(layerInSection('environment', { group: 'environment', key: 'shadow' }));
  assert(!layerInSection('form', { group: 'environment', key: 'shadow' }));
  assert(ratioInSection('access', 'Transport'));
  assert(ratioInSection('form', 'Building use'));
});
test('ground mask moves below extrusions rather than clipping their upper faces', () => {
  const layers = [
      { id: 'background' },
      { id: 'area-fill' },
      { id: 'building', type: 'fill-extrusion' },
      { id: 'screen-mask' },
    ],
    calls = [],
    map = {
      getLayer: (id) => layers.find((l) => l.id === id),
      getStyle: () => ({ layers }),
      moveLayer: (...args) => calls.push(args),
    };
  placeGroundMask(map);
  assert.deepEqual(calls, [['screen-mask', 'area-fill']]);
});
test('original grouped navigation keeps supporting tools inside their parent categories', () => {
  assert.equal(researchRoute('form','building-use').options.parentTool,'morphology');
  assert.equal(researchRoute('form','explode').options.parentTool,'profile');
  assert.ok(!researchSections.find(s => s.id === 'access').tools.some(t => t[0] === 'access-supp'));
  const environmentTools = researchSections.find(s => s.id === 'environment').tools.map(t => t[0]);
  assert.ok(!environmentTools.includes('reference') && !environmentTools.includes('environment-supp'));
  assert.ok(!environmentTools.includes('radiant'));
  for (const section of researchSections) for(const tool of section.tools) {
    if(tool[4]?.parentTool) assert(section.tools.some(parent=>parent[0]===tool[4].parentTool&&!parent[4]?.parentTool));
  }
});
