import { semanticRamp } from './analysis-semantics.js';
const windRamp = semanticRamp({ id: 'wind' }).map((c) =>
  [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255),
);
export function windTrailColour(value, maximum = 2) {
  const t =
      Math.max(0, Math.min(1, (Number(value) || 0) / Math.max(2, maximum))) * (windRamp.length - 1),
    i = Math.min(windRamp.length - 2, Math.floor(t)),
    f = t - i;
  return windRamp[i].map((v, j) => v + (windRamp[i + 1][j] - v) * f);
}
// MapLibre custom 3D geometry, not a draped GeoJSON line layer.
// API: https://maplibre.org/maplibre-gl-js/docs/API/interfaces/CustomLayerInterface/
export function createWindTrails3D(map) {
  const id = 'context-wind-trails-3d';
  let vertices = new Float32Array(0),
    count = 0,
    base = null;
  const layer = {
    id,
    type: 'custom',
    renderingMode: '3d',
    onAdd(_map, gl) {
      const shader = (type, source) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, source);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
        return s;
      };
      const vs = shader(
        gl.VERTEX_SHADER,
        'precision highp float;attribute vec3 a_pos;attribute vec3 a_colour;varying vec3 v_colour;uniform mat4 u_matrix;void main(){v_colour=a_colour;gl_Position=u_matrix*vec4(a_pos,1.0);}',
      );
      const fs = shader(
        gl.FRAGMENT_SHADER,
        'precision mediump float;varying vec3 v_colour;void main(){gl_FragColor=vec4(v_colour,1.0);}',
      );
      this.program = gl.createProgram();
      gl.attachShader(this.program, vs);
      gl.attachShader(this.program, fs);
      gl.linkProgram(this.program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(this.program, gl.LINK_STATUS))
        throw Error(gl.getProgramInfoLog(this.program));
      this.buffer = gl.createBuffer();
      this.vao = gl.createVertexArray?.();
      this.position = gl.getAttribLocation(this.program, 'a_pos');
      this.colour = gl.getAttribLocation(this.program, 'a_colour');
      this.matrix = gl.getUniformLocation(this.program, 'u_matrix');
    },
    render(gl, args) {
      if (!count || !base) return;
      const source =
        args.defaultProjectionData?.mainMatrix || args.modelViewProjectionMatrix || args;
      if (source.length !== 16) return;
      const m = new Float32Array(source);
      // Translate in double precision on CPU; vertices retain local precision.
      for (let i = 0; i < 4; i++)
        m[12 + i] =
          source[12 + i] + source[i] * base.x + source[4 + i] * base.y + source[8 + i] * base.z;
      gl.useProgram(this.program);
      if (this.vao) gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      if (this.dirty)
        gl.bufferData(gl.ARRAY_BUFFER, vertices.subarray(0, count * 6), gl.DYNAMIC_DRAW);
      this.dirty = false;
      gl.enableVertexAttribArray(this.position);
      gl.vertexAttribPointer(this.position, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(this.colour);
      gl.vertexAttribPointer(this.colour, 3, gl.FLOAT, false, 24, 12);
      gl.uniformMatrix4fv(this.matrix, false, m);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(false);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
      gl.lineWidth(1.5);
      gl.drawArrays(gl.LINES, 0, count);
      gl.depthMask(true);
      if (this.vao) gl.bindVertexArray(null);
    },
    onRemove(_map, gl) {
      if (this.vao) gl.deleteVertexArray(this.vao);
      gl.deleteBuffer(this.buffer);
      gl.deleteProgram(this.program);
    },
  };
  return {
    setTrails(paths, origin, elevation = 1.5, maximum = 2) {
      if (!globalThis.maplibregl?.MercatorCoordinate) return;
      if (!map.getLayer(id)) map.addLayer(layer);
      base = maplibregl.MercatorCoordinate.fromLngLat(origin, 0);
      const unit = base.meterInMercatorCoordinateUnits(),
        needed = paths.reduce((n, p) => n + Math.max(0, p.length - 1) * 12, 0);
      if (vertices.length < needed) vertices = new Float32Array(Math.ceil(needed * 1.25));
      let k = 0;
      for (const path of paths)
        for (let i = 1; i < path.length; i++) {
          const a = path[i - 1],
            b = path[i];
          vertices[k++] = a[0] * unit;
          vertices[k++] = -a[1] * unit;
          vertices[k++] = elevation * unit;
          for (const c of windTrailColour(a[2], maximum)) vertices[k++] = c;
          vertices[k++] = b[0] * unit;
          vertices[k++] = -b[1] * unit;
          vertices[k++] = elevation * unit;
          for (const c of windTrailColour(b[2], maximum)) vertices[k++] = c;
        }
      count = k / 6;
      layer.dirty = true;
      const host = map.getContainer();
      host.dataset.windTrailMode = '3d';
      host.dataset.windTrailVertices = String(count);
      host.dataset.windTrailElevation = String(elevation);
      map.triggerRepaint();
    },
    bringToFront() {
      if (map.getLayer(id)) map.moveLayer(id);
    },
    clear() {
      count = 0;
      map.triggerRepaint();
    },
    destroy() {
      count = 0;
      if (map.getLayer(id)) map.removeLayer(id);
    },
  };
}
