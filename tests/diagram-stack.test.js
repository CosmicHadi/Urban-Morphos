import test from 'node:test';
import assert from 'node:assert/strict';
import { composeStack, projection } from '../web/diagram-stack.js';
import { sizeVector } from '../web/vector-export.js';
const state = {
  siteName: 'Dubai & study',
  study: { center: [55.3, 25.2] },
  boundary: [
    [55.3, 25.2],
    [55.31, 25.2],
    [55.31, 25.21],
    [55.3, 25.21],
    [55.3, 25.2],
  ],
  data: { features: [] },
};
test('projected map stacks retain selected maps, unique clips, readable external legends and vector geometry', () => {
  for (const view of ['plan', 'isometric', 'axonometric']) {
    let out = composeStack(state, ['base', 'buildings'], view);
    assert.equal((out.svg.match(/data-plate=/g) || []).length, 2);
    assert.match(out.svg, /Dubai &amp; study/);
    assert.match(out.svg, /alignment-guide/);
    assert.equal((out.svg.match(/class="alignment-guide"/g) || []).length, 4);
    assert.match(out.svg, /stroke-dasharray="7 7"/);
    assert.match(out.svg, /font-size="18"/);
    assert.match(out.svg, /id="plate0-site"/);
    assert.match(out.svg, /id="plate1-site"/);
    assert.doesNotMatch(out.svg, /url\(#site\)|<image/);
    const ids = [...out.svg.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length);
    for (let pixels of [1024, 2048, 4096, 8192]) {
      let sized = sizeVector(out, pixels);
      assert.equal(Math.max(sized.width, sized.height), pixels);
      assert.match(sized.svg, new RegExp(`width="${sized.width}" height="${sized.height}"`));
    }
  }
});
test('parallel projection corners fit their documented extents at consistent scale', () => {
  for (const view of ['plan', 'isometric', 'axonometric']) {
    let p = projection(view),
      [a, b, c, d, e, f] = p.matrix;
    let points = [
      [0, 0],
      [512, 0],
      [512, 512],
      [0, 512],
    ].map(([x, y]) => [a * x + c * y + e, b * x + d * y + f]);
    assert.ok(
      Math.abs(
        Math.max(...points.map((p) => p[0])) - Math.min(...points.map((p) => p[0])) - p.width,
      ) < 0.001,
    );
    assert.ok(Math.abs(Math.max(...points.map((p) => p[1])) - p.height) < 0.001);
  }
});
