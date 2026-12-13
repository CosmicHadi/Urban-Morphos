import test from 'node:test';
import assert from 'node:assert/strict';
import { fromGeoJSON } from '../web/osm.js';
import { prepareSite } from '../web/research-data.js';
import { circle } from '../web/boundary.js';
import { unproject } from '../web/geometry.js';
import { prepareShadeStudy, shadowFootprint, inMulti } from '../web/shade-engine.js';
test('outside buildings affect shadows without appearing outside the selected display boundary', () => {
  const study = { id: 'dubai', name: 'Dubai', center: [55.3, 25.2], tz: 4 },
    geo = (p) => unproject(p, study.center),
    boundary = circle(study.center, 50),
    outside = {
      type: 'Feature',
      id: 'outside',
      properties: { building: 'yes', height: 50 },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [40, 40],
            [45, 40],
            [45, 45],
            [40, 45],
            [40, 40],
          ].map(geo),
        ],
      },
    },
    raw = fromGeoJSON({ type: 'FeatureCollection', features: [outside] }, study),
    data = prepareSite(raw, boundary, study),
    prepared = prepareShadeStudy({ data, sourceData: raw, study, boundary });
  assert.equal(prepared.buildings.length, 1);
  assert.equal(prepared.displayBuildings.length, 0);
  const shadow = shadowFootprint(
    prepared.buildings,
    { altitude: 45, vector: [Math.SQRT1_2, Math.SQRT1_2] },
    prepared.ring,
  );
  assert.ok(inMulti([20, 20], shadow));
});
