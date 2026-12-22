import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matrix, neutral } from '../src/image/adjust.ts';
import { centred, move, resize, toPixels, type Corner } from '../src/image/crop.ts';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

test('neutral sliders leave colours alone', () => {
  matrix(neutral).forEach((v, i) => near(v, i % 5 === 0 ? 1 : 0));
});

test('zero saturation gives equal channels', () => {
  const m = matrix({ ...neutral, saturation: -100 });
  for (let c = 0; c < 4; c++) { near(m[c], m[4 + c]); near(m[c], m[8 + c]); }
});

test('contrast keeps mid grey fixed', () => {
  const m = matrix({ ...neutral, contrast: 60 });
  near((m[0] + m[1] + m[2]) * 0.5 + m[3], 0.5);
});

test('warmth lifts red and lowers blue', () => {
  const m = matrix({ ...neutral, warmth: 100 });
  assert.ok(m[0] > 1 && m[10] < 1);
});

test('centred crop has the ratio and fits', () => {
  for (const ratio of [1, 4 / 3, 16 / 9, 3 / 2, 9 / 16]) {
    const r = centred(4000, 2250, ratio);
    near(r.w / r.h, ratio);
    assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= 4000.001 && r.y + r.h <= 2250.001);
  }
});

test('resizing never leaves the image and keeps the ratio', () => {
  const corners: Corner[] = ['nw', 'ne', 'sw', 'se'];
  for (const ratio of [null, 1, 16 / 9, 9 / 16]) {
    for (const corner of corners) {
      for (const [px, py] of [[-500, -500], [9000, 9000], [300, 200], [610, 390], [-50, 700]]) {
        const start = ratio ? centred(1000, 800, ratio) : { x: 200, y: 200, w: 500, h: 300 };
        const r = resize(start, corner, px, py, 1000, 800, ratio);
        assert.ok(r.x >= -1e-6 && r.y >= -1e-6 && r.x + r.w <= 1000.001 && r.y + r.h <= 800.001, JSON.stringify({ ratio, corner, px, py, r }));
        assert.ok(r.w > 0 && r.h > 0);
        if (ratio) near(r.w / r.h, ratio);
      }
    }
  }
});

test('moving stops at the edges', () => {
  assert.deepEqual(move({ x: 10, y: 10, w: 50, h: 50 }, -100, 900, 200, 200), { x: 0, y: 150, w: 50, h: 50 });
});

test('pixel rounding stays inside', () => {
  const r = toPixels({ x: 99.7, y: 0.4, w: 0.6, h: 100.4 }, 100, 100);
  assert.ok(r.x + r.w <= 100 && r.y + r.h <= 100 && r.w >= 1);
});
