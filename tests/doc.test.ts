import assert from 'node:assert/strict';
import test from 'node:test';
import { columnName, parseTable, separatorOf, tableSheet } from '../src/doc/table.ts';

test('splits quoted fields', () => {
  assert.deepEqual(parseTable('a,"b,c","say ""hi""","two\nlines"\r\n1,,3,', ','), [
    ['a', 'b,c', 'say "hi"', 'two\nlines'],
    ['1', '', '3', ''],
  ]);
  assert.deepEqual(parseTable('', ','), []);
  assert.deepEqual(parseTable('one\n', ','), [['one']]);
});

test('finds the separator', () => {
  assert.equal(separatorOf('name,total\n'), ',');
  assert.equal(separatorOf('name;total;"a,b,c"\n'), ';');
  assert.equal(separatorOf('single'), ',');
});

test('numbers sit on the right and empty cells are empty', () => {
  const [row] = tableSheet('Ali,"1,200",,-3.5%', false).rows;
  assert.deepEqual(row, [{ t: 'Ali', n: false }, { t: '1,200', n: true }, null, { t: '-3.5%', n: true }]);
});

test('names columns like Excel', () => {
  assert.deepEqual([0, 25, 26, 51, 702].map(columnName), ['A', 'Z', 'AA', 'AZ', 'AAA']);
});
