import test from 'node:test';
import assert from 'node:assert/strict';
import { createSectionProfile, sectionSVG } from '../web/section-profile.js';
import { unproject } from '../web/geometry.js';
test('flat site section ignores terrain relief and retains proportional source building height', () => {
  const origin = [55, 25],
    geo = (p) => unproject(p, origin),
    profile = createSectionProfile({
      origin,
      start: geo([0, 0]),
      end: geo([100, 0]),
      flatGround: true,
      terrain: {
        cells: [
          { x: 0, y: 0, size: 100, elevation: 12 },
          { x: 100, y: 0, size: 100, elevation: 35 },
        ],
      },
      features: [
        {
          id: 'b',
          properties: { kind: 'building', displayHeight: 20, heightProxy: false },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [30, -5],
                [40, -5],
                [40, 5],
                [30, 5],
                [30, -5],
              ].map(geo),
            ],
          },
        },
      ],
    });
  assert.ok(profile.samples.every((p) => p.elevation === 0));
  assert.equal(profile.terrainAvailable, false);
  assert.equal(profile.buildings[0].ground, 0);
  assert.equal(profile.buildings[0].height, 20);
  const drawing = sectionSVG(profile);
  assert.match(drawing.svg, /data-section-ground/);
  assert.match(drawing.svg, /flat baseline/);
  assert.doesNotMatch(drawing.svg, /terrain unavailable/);
});
