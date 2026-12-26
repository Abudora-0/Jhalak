import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultView, looksLikeStrip, offsets, pageAt, spreadOf, spreads, viewFor, type Page } from '../src/comic/layout.ts';

const page: Page = [800, 1200];
const strip: Page = [800, 9000];
const wide: Page = [1600, 1200];

test('long strips are told apart from pages', () => {
  assert.equal(looksLikeStrip([page, page, strip]), false);
  assert.equal(looksLikeStrip([page, strip, strip]), true);
});

test('a new book keeps the series settings but not an unfit mode', () => {
  const series = { ...defaultView, mode: 'double' as const, rtl: false };
  assert.equal(viewFor([page], undefined, series).mode, 'double');
  assert.equal(viewFor([page], undefined, series).rtl, false);
  assert.equal(viewFor([strip], undefined, series).mode, 'strip');
  assert.equal(viewFor([page], undefined, { ...series, mode: 'strip' }).mode, 'page');
  assert.equal(viewFor([strip], { ...series, mode: 'page' }).mode, 'page');
});

test('two page mode leaves the cover and wide scans alone', () => {
  assert.deepEqual(spreads([page, page, page, wide, page, page, page], true), [[0], [1, 2], [3], [4, 5], [6]]);
  assert.deepEqual(spreads([page, page, page], false), [[0, 1], [2]]);
  assert.equal(spreadOf([[0], [1, 2], [3]], 2), 1);
});

test('the page at a height of the strip', () => {
  const tops = offsets([page, page, page], 400, 10);
  assert.deepEqual(tops, [0, 610, 1220, 1830]);
  assert.equal(pageAt(tops, -50), 0);
  assert.equal(pageAt(tops, 609), 0);
  assert.equal(pageAt(tops, 610), 1);
  assert.equal(pageAt(tops, 5000), 2);
});
