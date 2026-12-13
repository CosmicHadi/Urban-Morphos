import { buildingsOBJ } from './map-output.js';
import { project } from './geometry.js';
import earcut from './vendor/earcut.js';
export function buildingMeshes(data, origin) {
  const objects = [];
  let current = null,
    total = 0;
  for (const line of buildingsOBJ(data, origin).text.split('\n')) {
    const [kind, ...values] = line.split(/\s+/);
    if (kind === 'o') {
      current = { name: values.join('_'), base: total, vertices: [], faces: [] };
      objects.push(current);
    } else if (kind === 'v') {
      current.vertices.push(values.map(Number));
      total++;
    } else if (kind === 'f') current.faces.push(values.map((n) => Number(n) - 1 - current.base));
  }
  return objects;
}
export function stlMeshes(data, origin, boundary, { scale = 1000, baseThickness = 2 } = {}) {
  const factor = 1000 / Math.max(1, scale),
    objects = buildingMeshes(data, origin).map((m) => ({
      ...m,
      vertices: m.vertices.map((p) => p.map((v) => v * factor)),
    }));
  if (baseThickness > 0 && boundary?.length >= 4) {
    const points = boundary.slice(0, -1).map((p) => project(p, origin).map((v) => v * factor)),
      tris = earcut(points.flat(), null, 2),
      n = points.length,
      vertices = [...points.map((p) => [...p, -baseThickness]), ...points.map((p) => [...p, 0])],
      faces = [];
    for (let i = 0; i < tris.length; i += 3) {
      const [a, b, c] = tris.slice(i, i + 3);
      faces.push([a + n, b + n, c + n], [c, b, a]);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      faces.push([i, j, j + n, i + n]);
    }
    objects.push({ name: 'Area_base', vertices, faces });
  }
  return objects;
}
export function binarySTL(objects) {
  const triangles = [];
  for (const mesh of objects)
    for (const f of mesh.faces) {
      if (f.length < 3) continue;
      for (let i = 1; i < f.length - 1; i++)
        triangles.push([mesh.vertices[f[0]], mesh.vertices[f[i]], mesh.vertices[f[i + 1]]]);
    }
  const bytes = new ArrayBuffer(84 + triangles.length * 50),
    view = new DataView(bytes);
  new Uint8Array(bytes, 0, 80).set(
    new TextEncoder().encode('Urban Morphos / scaled model; STL coordinates in millimetres'),
  );
  view.setUint32(80, triangles.length, true);
  let at = 84;
  for (const [a, b, c] of triangles) {
    const u = b.map((v, i) => v - a[i]),
      v = c.map((v, i) => v - a[i]),
      n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]],
      length = Math.hypot(...n) || 1;
    for (const vector of [n.map((v) => v / length), a, b, c])
      for (const value of vector) {
        view.setFloat32(at, value, true);
        at += 4;
      }
    view.setUint16(at, 0, true);
    at += 2;
  }
  return new Uint8Array(bytes);
}
export function meshDXF(objects) {
  const out = [
    '0',
    'SECTION',
    '2',
    'HEADER',
    '9',
    '$ACADVER',
    '1',
    'AC1027',
    '9',
    '$INSUNITS',
    '70',
    '6',
    '0',
    'ENDSEC',
    '0',
    'SECTION',
    '2',
    'ENTITIES',
  ];
  for (const mesh of objects)
    for (const face of mesh.faces) {
      const points = face.map((i) => mesh.vertices[i]);
      if (points.length === 3) points.push(points[2]);
      out.push('0', '3DFACE', '100', 'AcDbEntity', '8', mesh.name, '100', 'AcDbFace');
      points
        .slice(0, 4)
        .forEach((p, i) =>
          out.push(
            String(10 + i),
            String(p[0]),
            String(20 + i),
            String(p[1]),
            String(30 + i),
            String(p[2]),
          ),
        );
    }
  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\r\n') + '\r\n';
}
