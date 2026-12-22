import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeBoxes } from '../src/pdf/rects.ts';
import { findIn, indexPage } from '../src/pdf/search.ts';

const box = (left: number, top: number, w: number, h = 10) => ({ left, top, right: left + w, bottom: top + h });

test('selection boxes join per line but not across columns', () => {
  const out = mergeBoxes([box(0, 0, 50), box(0, 0, 50), box(53, 1, 40), box(0, 14, 60), box(300, 0, 40), box(5, 5, 0)]);
  assert.deepEqual(out, [{ left: 0, top: 0, right: 93, bottom: 11 }, box(300, 0, 40), box(0, 14, 60)]);
});

test('browser rectangles keep their values', () => {
  class Rect { get left() { return 1; } get top() { return 2; } get right() { return 30; } get bottom() { return 12; } }
  assert.deepEqual(mergeBoxes([new Rect()]), [{ left: 1, top: 2, right: 30, bottom: 12 }]);
});

test('search crosses items and line ends', () => {
  const page = indexPage([{ str: 'After one sta' }, { str: 'tic route was', hasEOL: true }, { str: 'configured (twice).' }]);
  assert.deepEqual(findIn(page, 'STATIC'), [[{ item: 0, from: 10, to: 13 }, { item: 1, from: 0, to: 3 }]]);
  assert.deepEqual(findIn(page, 'was  configured').length, 1);
  assert.equal(findIn(page, '(twice).').length, 1);
  assert.equal(findIn(page, 't').length, 5);
  assert.equal(findIn(page, '  ').length, 0);
});
