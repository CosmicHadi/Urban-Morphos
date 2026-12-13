import { unproject } from './geometry.js';
export function benchmarkGeoJSON(study) {
  const origin = study.center,
    ring = (x, y, w, h) =>
      [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
        [x, y],
      ].map((p) => unproject(p, origin)),
    building = (id, x) => ({
      type: 'Feature',
      id,
      properties: {
        building: 'residential',
        height: 20,
        'building:levels': 6,
        source: 'Synthetic analytical box-canyon reference; defined dimensions, not a field survey',
        height_verification: 'benchmark-defined',
      },
      geometry: { type: 'Polygon', coordinates: [ring(x, -100, 30, 200)] },
    });
  return {
    type: 'FeatureCollection',
    metadata: {
      source:
        'Synthetic box canyon: two20m-high blocks,40m façade gap. Software reference, not actual ' +
        study.name +
        ' morphology.',
      observationDate: null,
      acquiredAt: new Date().toISOString(),
      benchmark: true,
    },
    features: [
      building('benchmark-west', -50),
      building('benchmark-east', 20),
      {
        type: 'Feature',
        id: 'benchmark-street',
        properties: {
          highway: 'residential',
          name: 'Analytical reference street',
          sidewalk: 'both',
          width: 10,
          'sidewalk:left:width': 3,
          'sidewalk:right:width': 3,
          source: 'Defined synthetic reference geometry',
        },
        geometry: {
          type: 'LineString',
          coordinates: [unproject([0, -110], origin), unproject([0, 110], origin)],
        },
      },
    ],
  };
}
