import assert from 'node:assert/strict';
import test from 'node:test';
import { dragFor, dragSeconds, third } from '../src/video/gestures.ts';

test('a small movement is still a click', () => assert.equal(dragFor(5, 8, 100, 1000), null));
test('sideways seeks, up and down depends on the half', () => {
  assert.equal(dragFor(40, 10, 100, 1000), 'seek');
  assert.equal(dragFor(5, -40, 100, 1000), 'brightness');
  assert.equal(dragFor(5, -40, 900, 1000), 'volume');
});
test('a drag across a long video moves two minutes', () => {
  assert.equal(dragSeconds(500, 1000, 3600), 60);
  assert.equal(dragSeconds(-500, 1000, 30), -15);
});
test('thirds', () => assert.deepEqual([third(10, 900), third(450, 900), third(890, 900)], ['left', 'middle', 'right']));
