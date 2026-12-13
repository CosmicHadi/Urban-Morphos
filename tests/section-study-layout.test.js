import test from 'node:test';
import assert from 'node:assert/strict';
import { streetStudyShell } from '../web/section-survey-layout.js';
test('study shell keeps shared inputs single and separates geometry, shade and airflow evidence', () => {
  const html = streetStudyShell({
    city: 'Dubai <test>',
    date: '2026-06-21',
    sections: [{ name: 'A', typology: 'footway' }, { name: 'B' }, { name: 'C' }],
    selected: 0,
    street: { name: 'A' },
    frame: { label: '12:00' },
    metrics: [
      ['Axis', '90°'],
      ['Gap', '20 m'],
      ['Height', '15 m'],
      ['H/W', '0.75'],
      ['Shade', '50%'],
      ['Regional wind', '3 m/s'],
    ],
    hourCount: 144,
    index: 72,
    methods: '<details><summary>Methods</summary></details>',
  });
  assert.equal((html.match(/data-street-date/g) || []).length, 1);
  assert.equal((html.match(/data-street="play"/g) || []).length, 1);
  assert.equal((html.match(/data-street-case=/g) || []).length, 3);
  for (const id of ['geometry', 'shade', 'airflow'])
    assert.equal((html.match(new RegExp('data-result-group="' + id + '"', 'g')) || []).length, 1);
  assert.ok(html.indexOf('data-result-group="geometry"') < html.indexOf('data-street-figure'));
  assert.match(html, /Dubai &lt;test&gt;/);
  assert.doesNotMatch(html, /3D|perspective|NaN|undefined/);
});

test('street studio keeps the plan left and two independent simultaneous analysis mounts', () => {
  const html = streetStudyShell({
    city: 'Dubai',
    date: '2026-11-01',
    sections: [],
    metrics: [],
    analysis: 'wind',
  });
  assert.match(html, /street-studio-grid/);
  assert.match(html, /street-plan-panel/);
  assert.match(html, /data-street-wind-figure/);
  assert.ok(html.indexOf('street-plan-panel') < html.indexOf('street-simulation-stack'));
  assert.ok(
    html.indexOf('data-result-group="shade"') < html.indexOf('data-result-group="airflow"'),
  );
  assert.doesNotMatch(html, /data-street-analysis=/);
});
