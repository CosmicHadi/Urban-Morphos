import test from 'node:test';
import assert from 'node:assert/strict';
import {
  streetSurveyRoutes,
  stationOnStreet,
  surveyStationTriplets,
} from '../web/street-survey.js';
import { unproject, project } from '../web/geometry.js';
import { selectedSiteSectionPlan } from '../web/section-site-plan.js';
const origin = [55.3, 25.2],
  p = (x, y) => unproject([x, y], origin),
  boundary = [p(-200, -200), p(200, -200), p(200, 200), p(-200, 200), p(-200, -200)];
test('street plan targets name source streets safely and leave sequential keyboard selection to the street picker', () => {
  const svg = selectedSiteSectionPlan({
    features: [
      {
        id: 'road-1',
        properties: { highway: 'residential', name: 'A "street" <test>' },
        geometry: { type: 'LineString', coordinates: [p(-50, 0), p(50, 0)] },
      },
    ],
    boundary,
    study: { name: 'QA', center: origin },
  });
  assert.match(svg, /aria-label="Study street: A &quot;street&quot; &lt;test&gt; · road-1"/);
  assert.match(svg, /data-plan-road="road-1" role="button" tabindex="-1"/);
  assert.doesNotMatch(svg, /NaN|Infinity/);
});
test('three stations follow one bent street at exact 30/50 metre chainage without bridging gaps', () => {
  const f = {
      type: 'Feature',
      id: 'a',
      properties: { highway: 'residential', name: 'Test street', sidewalk: 'both' },
      geometry: { type: 'LineString', coordinates: [p(-100, 0), p(0, 0), p(0, 100)] },
    },
    g = { ...f, id: 'b', geometry: { type: 'LineString', coordinates: [p(100, 0), p(100, 100)] } },
    routes = streetSurveyRoutes([f, g], origin, boundary, 30);
  assert.equal(routes.length, 2);
  for (const spacing of [30, 50]) {
    const stations = surveyStationTriplets(routes[0], spacing, origin, boundary)[0];
    assert.equal(stations.length, 3);
    assert(Math.abs(stations[1].chainage - stations[0].chainage - spacing) < 1e-7);
    assert(Math.abs(stations[2].chainage - stations[1].chainage - spacing) < 1e-7);
  }
  const bent = stationOnStreet(routes[0], 150, origin),
    local = project(bent.center, origin);
  assert(Math.abs(local[0]) < 1e-6 && Math.abs(local[1] - 50) < 1e-6);
});
test('cut plan uses selected-site geometry and exactly three labelled real cuts', () => {
  const sections = [0, 30, 60].map((y, i) => ({
      center: p(0, y),
      start: p(-40, y),
      end: p(40, y),
      surveyPath: [p(0, -80), p(0, 80)],
    })),
    svg = selectedSiteSectionPlan({
      features: [],
      boundary,
      study: { name: 'QA', center: origin },
      sections,
    });
  assert.equal((svg.match(/data-survey-cut=/g) || []).length, 3);
  assert.match(svg, /E–F/);
  assert.match(svg, /selected site/);
  assert.doesNotMatch(svg, /NaN|Infinity/);
});
