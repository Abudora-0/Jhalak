import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clock, describe, resumeAt, shift, trackName } from '../src/video/format.ts';

test('clock', () => {
  assert.deepEqual([0, 59.9, 767, 3661].map(clock), ['0:00', '0:59', '12:47', '1:01:01']);
});
test('quality names', () => {
  assert.equal(describe(1920, 1080, 'hevc'), '1080p HEVC');
  assert.equal(describe(1920, 800, 'h264'), '1080p H.264');
  assert.equal(describe(3840, 2160, 'av1'), '4K AV1');
  assert.equal(describe(1080, 1920, 'h264'), '1080p H.264');
  assert.equal(describe(640, 480, 'xvid'), '480p XVID');
});
test('track names', () => {
  assert.equal(trackName({ id: 1, type: 'audio', lang: 'urd' }, 1), 'Urdu');
  assert.equal(trackName({ id: 1, type: 'sub', lang: 'eng', title: 'Forced' }, 1), 'English, Forced');
  assert.equal(trackName({ id: 1, type: 'sub', lang: 'und' }, 3), 'Track 3');
  assert.equal(trackName({ id: 1, type: 'sub', lang: '??' }, 3), '??');
});
test('resume skips the start and the end', () => {
  assert.equal(resumeAt(5, 600), null);
  assert.equal(resumeAt(300, 600), 300);
  assert.equal(resumeAt(590, 600), null);
});
test('timing in words', () => {
  assert.deepEqual([0, 0.3, -1.2].map(shift), ['In step', '0.3 s later', '1.2 s earlier']);
});
