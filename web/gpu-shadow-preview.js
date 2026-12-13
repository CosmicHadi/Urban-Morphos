import earcut from './vendor/earcut.js';
import { solarAt } from './map-model.js';
import { shadeDaylight, shadeTimes } from './shade-engine.js';
const dot = (a, b) => a.reduce((n, v, i) => n + v * b[i], 0),
  cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ],
  normal = (a) => {
    const n = Math.hypot(...a);
    return a.map((v) => v / n);
  };
function triangles(polygons, z = 0) {
  const out = [];
  for (const rings of polygons) {
    const flat = [],
      holes = [];
    for (const [i, r] of rings.entries()) {
      if (i) holes.push(flat.length / 2);
      for (const p of r.slice(0, -1)) flat.push(...p);
    }
    const ids = earcut(flat, holes, 2);
    for (const i of ids) out.push(flat[i * 2], flat[i * 2 + 1], z);
  }
  return out;
}
function mesh(buildings) {
  const out = [];
  for (const b of buildings) {
    if (!(b.height > 0)) continue;
    out.push(...triangles([b.rings], b.height));
    const base = Math.max(0, b.baseHeight || 0);
    for (const r of b.rings)
      for (let i = 1; i < r.length; i++) {
        const a = r[i - 1],
          c = r[i];
        out.push(
          a[0],
          a[1],
          base,
          c[0],
          c[1],
          base,
          c[0],
          c[1],
          b.height,
          a[0],
          a[1],
          base,
          c[0],
          c[1],
          b.height,
          a[0],
          a[1],
          b.height,
        );
      }
  }
  return new Float32Array(out);
}
function program(gl, vertex, fragment) {
  const compile = (type, source) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    return s;
  };
  const p = gl.createProgram(),
    v = compile(gl.VERTEX_SHADER, vertex),
    f = compile(gl.FRAGMENT_SHADER, fragment);
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.linkProgram(p);
  gl.deleteShader(v);
  gl.deleteShader(f);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
  return p;
}
export function gpuShadePreview(prepared, date, { resolution = 512, onProgress = () => {} } = {}) {
  const canvas =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(resolution, resolution)
      : document.createElement('canvas');
  canvas.width = canvas.height = resolution;
  const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
  if (!gl)
    return {
      supported: false,
      reason: 'WebGL2 is unavailable; exact worker calculation remains active.',
    };
  const started = performance.now(),
    resources = [];
  try {
    const size = Math.min(2048, Math.max(64, Math.round(resolution))),
      points = prepared.ring,
      xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1]),
      bounds = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
      vertices = mesh(prepared.buildings),
      ground = new Float32Array(triangles(prepared.open)),
      all = [...vertices, ...ground];
    const geometry = program(
      gl,
      '#version 300 es\nlayout(location=0)in vec3 p;uniform mat4 matrix;void main(){gl_Position=matrix*vec4(p,1.);}',
      '#version 300 es\nprecision highp float;out vec4 c;void main(){c=vec4(1.);}',
    );
    const quad =
      '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}';
    const accumulate = program(
      gl,
      quad,
      '#version 300 es\nprecision highp float;precision highp int;uniform highp usampler2D previous;uniform sampler2D groundMask;uniform sampler2D shadowDepth;uniform mat4 lightMatrix;uniform vec4 bounds;uniform float size;uniform uint seconds;layout(location=0)out uint total;void main(){ivec2 pixel=ivec2(gl_FragCoord.xy);vec2 uv=gl_FragCoord.xy/size;uint old=texelFetch(previous,pixel,0).r;if(texture(groundMask,uv).r<.5){total=0u;return;}vec2 p=mix(bounds.xy,bounds.zw,uv);vec4 light=lightMatrix*vec4(p,0.,1.);vec3 q=light.xyz*.5+.5;bool inside=all(greaterThanEqual(q,vec3(0.)))&&all(lessThanEqual(q,vec3(1.)));bool shadow=inside&&q.z>texture(shadowDepth,q.xy).r+.00003;total=old+(shadow?seconds:0u);}',
    );
    const fbo = gl.createFramebuffer();
    resources.push(['f', fbo]);
    const texture = (internal, format, type) => {
        const t = gl.createTexture();
        resources.push(['t', t]);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, internal, size, size, 0, format, type, null);
        for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
          gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return t;
      },
      mask = texture(gl.R8, gl.RED, gl.UNSIGNED_BYTE),
      depth = texture(gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT),
      counts = [
        texture(gl.R32UI, gl.RED_INTEGER, gl.UNSIGNED_INT),
        texture(gl.R32UI, gl.RED_INTEGER, gl.UNSIGNED_INT),
      ];
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, size, size);
    const attach = (colour, withDepth = false) => {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colour, 0);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.DEPTH_ATTACHMENT,
        gl.TEXTURE_2D,
        withDepth ? depth : null,
        0,
      );
      gl.drawBuffers([colour ? gl.COLOR_ATTACHMENT0 : gl.NONE]);
      gl.readBuffer(colour ? gl.COLOR_ATTACHMENT0 : gl.NONE);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw Error('Required integer/depth framebuffer is unsupported.');
    };
    const buffer = gl.createBuffer();
    resources.push(['b', buffer]);
    const draw = (v, m) => {
      gl.useProgram(geometry);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.uniformMatrix4fv(gl.getUniformLocation(geometry, 'matrix'), false, m);
      gl.drawArrays(gl.TRIANGLES, 0, v.length / 3);
    };
    const groundMatrix = new Float32Array([
      2 / (bounds[2] - bounds[0]),
      0,
      0,
      0,
      0,
      2 / (bounds[3] - bounds[1]),
      0,
      0,
      0,
      0,
      1,
      0,
      -(bounds[2] + bounds[0]) / (bounds[2] - bounds[0]),
      -(bounds[3] + bounds[1]) / (bounds[3] - bounds[1]),
      0,
      1,
    ]);
    attach(mask);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    draw(ground, groundMatrix);
    for (const t of counts) {
      attach(t);
      gl.clearBufferuiv(gl.COLOR, 0, new Uint32Array(4));
    }
    const daylight = shadeDaylight(date, prepared.study),
      window = prepared.settings.studyWindow || [daylight.start, daylight.end],
      times = shadeTimes(
        Math.max(daylight.start, window[0]),
        Math.max(Math.max(daylight.start, window[0]), Math.min(daylight.end, window[1])),
        prepared.settings.interval,
      ),
      durations = [],
      pixels = new Uint32Array(size * size);
    let current = 0,
      totalSeconds = 0;
    for (const [i, time] of times.entries()) {
      const sun = solarAt(date, time.hour, prepared.study);
      if (sun.altitude <= 0) continue;
      const a = (sun.altitude * Math.PI) / 180,
        L = [sun.vector[0] * Math.cos(a), sun.vector[1] * Math.cos(a), Math.sin(a)],
        R = normal(cross([0, 0, 1], L)),
        U = cross(L, R),
        values = [[], [], []];
      for (let j = 0; j < all.length; j += 3) {
        const p = all.slice(j, j + 3);
        values[0].push(dot(p, R));
        values[1].push(dot(p, U));
        values[2].push(dot(p, L));
      }
      const c = values.map(
          (v) =>
            (v.reduce((n, x) => Math.min(n, x), Infinity) +
              v.reduce((n, x) => Math.max(n, x), -Infinity)) /
            2,
        ),
        h = values.map((v) =>
          Math.max(
            1,
            (v.reduce((n, x) => Math.max(n, x), -Infinity) -
              v.reduce((n, x) => Math.min(n, x), Infinity)) /
              2 +
              2,
          ),
        ),
        matrix = new Float32Array([
          R[0] / h[0],
          U[0] / h[1],
          -L[0] / h[2],
          0,
          R[1] / h[0],
          U[1] / h[1],
          -L[1] / h[2],
          0,
          R[2] / h[0],
          U[2] / h[1],
          -L[2] / h[2],
          0,
          -c[0] / h[0],
          -c[1] / h[1],
          c[2] / h[2],
          1,
        ]);
      attach(null, true);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      gl.clearDepth(1);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      draw(vertices, matrix);
      gl.disable(gl.DEPTH_TEST);
      attach(counts[1 - current]);
      gl.useProgram(accumulate);
      for (const [unit, name, t] of [
        [0, 'previous', counts[current]],
        [1, 'groundMask', mask],
        [2, 'shadowDepth', depth],
      ]) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.uniform1i(gl.getUniformLocation(accumulate, name), unit);
      }
      gl.uniformMatrix4fv(gl.getUniformLocation(accumulate, 'lightMatrix'), false, matrix);
      gl.uniform4fv(gl.getUniformLocation(accumulate, 'bounds'), bounds);
      gl.uniform1f(gl.getUniformLocation(accumulate, 'size'), size);
      const seconds = Math.round(time.weight * 3600);
      gl.uniform1ui(gl.getUniformLocation(accumulate, 'seconds'), seconds);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      current = 1 - current;
      totalSeconds += seconds;
      onProgress(i + 1, times.length);
    }
    attach(counts[current]);
    gl.readPixels(0, 0, size, size, gl.RED_INTEGER, gl.UNSIGNED_INT, pixels);
    attach(mask);
    const eligible = new Uint8Array(size * size);
    gl.readPixels(0, 0, size, size, gl.RED, gl.UNSIGNED_BYTE, eligible);
    let sum = 0,
      n = 0;
    for (let i = 0; i < pixels.length; i++)
      if (eligible[i]) {
        sum += pixels[i];
        n++;
      }
    const error = gl.getError();
    if (error !== gl.NO_ERROR) throw Error('GPU operation failed: ' + error);
    gl.deleteProgram(geometry);
    gl.deleteProgram(accumulate);
    return {
      supported: true,
      resolution: size,
      bounds,
      seconds: pixels,
      totalSeconds,
      groundFraction: n && totalSeconds ? sum / n / totalSeconds : null,
      pixelMetres: [(bounds[2] - bounds[0]) / size, (bounds[3] - bounds[1]) / size],
      elapsedMilliseconds: performance.now() - started,
      method:
        'WebGL2 orthographic solar depth pass, R32UI weighted-seconds ping-pong accumulation. Raster screening preview; exact vector/line worker outcomes remain authoritative.',
    };
  } catch (e) {
    return { supported: false, reason: e.message };
  } finally {
    for (const [k, v] of resources)
      gl[k === 't' ? 'deleteTexture' : k === 'f' ? 'deleteFramebuffer' : 'deleteBuffer'](v);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
