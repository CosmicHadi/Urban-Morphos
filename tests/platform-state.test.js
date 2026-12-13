import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkspaceMemory, boundedPaneWidth } from '../web/platform-state.js';
import { workspaceReadiness } from '../web/platform-state.js';
test('site readiness distinguishes a selected boundary from available analysis and reports load failures', () => {
  const state = { cityChosen: false, study: { name: 'Dubai' }, loaded: false, boundary: null };
  assert.equal(workspaceReadiness(state).label, 'Choose city');
  state.cityChosen = true;
  assert.equal(workspaceReadiness(state).action, 'Set study area →');
  state.boundary = [
    [55, 25],
    [55.01, 25],
    [55, 25.01],
    [55, 25],
  ];
  assert.equal(workspaceReadiness(state).site, 'Dubai · boundary ready');
  assert.equal(workspaceReadiness(state).action, 'Load site data →');
  state.siteLoading = true;
  assert.equal(workspaceReadiness(state).kind, 'loading');
  state.loaded = true;
  assert.equal(
    workspaceReadiness(state).kind,
    'loading',
    'refresh must not announce ready while loading',
  );
  state.siteLoading = false;
  state.siteLoadError = true;
  assert.equal(workspaceReadiness(state).site, 'Dubai · previous data retained');
  state.loaded = false;
  assert.equal(workspaceReadiness(state).site, 'Dubai · boundary retained');
  state.siteLoadError = false;
  state.loaded = true;
  assert.equal(workspaceReadiness(state).action, null);
});
test('route memory keeps stage tool and state separate and invalidates changed sites', () => {
  const m = createWorkspaceMemory();
  m.scope('site-a:1');
  m.save('form', 'building-use', { zoom: 14 });
  m.save('environment', 'shade', { date: '2026-06-21' });
  assert.equal(m.last('form'), 'building-use');
  assert.equal(m.get('form', 'building-use').zoom, 14);
  m.scope('site-a:1');
  assert.equal(m.last('environment'), 'shade');
  m.scope('site-b:2');
  assert.equal(m.last('form'), undefined);
  assert.equal(m.get('form', 'building-use'), undefined);
});
test('splitter bounds retain usable canvas and reject malformed saved widths', () => {
  assert.equal(boundedPaneWidth(-100, { edge: 'left' }), 220);
  assert.equal(boundedPaneWidth(9999, { edge: 'left' }), 420);
  assert.equal(boundedPaneWidth('bad'), 360);
  assert.ok(boundedPaneWidth(9999, { viewport: 1280, other: 280 }) <= 640);
  assert.equal(boundedPaneWidth(9999, { comparison: true, viewport: 1600 }), 960);
});
