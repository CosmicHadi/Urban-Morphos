import test from 'node:test';
import assert from 'node:assert/strict';
import { contextLegend, contextColour } from '../web/context-map.js';
import {
  semanticCategoryColour,
  semanticRamp,
  legendExplanation,
} from '../web/analysis-semantics.js';
const feature = (value) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [0, 0] },
  properties: { value },
});
test('live analyses use fixed semantic scales regardless of obsolete palette state', () => {
  for (const id of ['wind', 'syntax', 'pedflow', 'carflow', 'access', 'heat', 'solar']) {
    const r = {
      id,
      title: id,
      unit: id === 'wind' ? 'local / inflow speed' : 'index',
      features: [feature(0), feature(2)],
    };
    assert.deepEqual(contextLegend(r, 'mist').ramp, semanticRamp(r));
    assert.deepEqual(contextLegend(r, 'mist').ramp, contextLegend(r, 'ember').ramp);
  }
});
test('wind ratios and constant values explain their meaning instead of a meaningless 1–1 ramp', () => {
  const r = { id: 'wind', unit: 'local / inflow speed', features: [feature(1), feature(1)] },
    l = contextLegend(r);
  assert.equal(l.min, 0);
  assert.equal(l.max, 2);
  assert.equal(l.constant, true);
  assert.match(l.description, /1 = unchanged/);
  assert.match(l.constantLabel, /same calculated value/);
  assert.notEqual(contextColour(0, l), contextColour(2, l));
});
test('categorical program legends distinguish activity uses and keep explicit source land cover colours', () => {
  const fs = ['Groceries', 'Health', 'Education', 'Transport'].map((category) => ({
      ...feature(1),
      properties: { category },
    })),
    l = contextLegend({ id: 'program', unit: 'category', features: fs });
  assert.equal(new Set(l.categories.map((c) => c.color)).size, 4);
  assert.equal(semanticCategoryColour('Trees', '#006400'), '#006400');
  assert.equal(semanticCategoryColour('Unknown'), '#d5d8dc');
});
test('legend explanations distinguish indices, measured units and scenario counts', () => {
  assert.match(
    legendExplanation({ id: 'heat', unit: 'index 0–1' }).description,
    /not measured degrees Celsius/,
  );
  assert.match(
    legendExplanation({ id: 'heat', unit: '°C' }).description,
    /not pedestrian air temperature/,
  );
  assert.match(
    legendExplanation({ id: 'carflow', unit: 'vehicles/hour' }).description,
    /Estimated vehicles/,
  );
  assert.match(
    legendExplanation({
      id: 'syntax',
      title: 'Angular segment analysis · NAIN',
      method: 'NAIN and NACH formulae',
    }).description,
    /Integration/,
  );
  assert.match(
    legendExplanation({ id: 'syntax', title: 'Angular segment analysis · NACH' }).description,
    /Choice/,
  );
});

test('legacy generic category colours cannot make map and legend disagree', () => {
  const f = { ...feature(1), properties: { category: 'Health', color: '#9ab6b0' } },
    l = contextLegend({ id: 'program', unit: 'category', features: [f] });
  assert.equal(l.categories[0].color, semanticCategoryColour('Health', '#9ab6b0'));
  assert.notEqual(l.categories[0].color, '#9ab6b0');
});
