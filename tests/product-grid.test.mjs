import test from 'node:test';
import assert from 'node:assert/strict';
import { gridRowHeight, gridWindow, LEFT_OFFSET } from '../src/lib/productGrid.js';

test('small scrolls keep the same rows until a column crosses a boundary', () => {
  const range = (top) => gridWindow(1000, 2, 300, top, 800);
  assert.deepEqual(range(1500), range(1518));
  assert.equal(range(1500).start, 1);
  assert.equal(range(1500).leftStart, 0);
  assert.equal(range(1500 + LEFT_OFFSET).leftStart, 1);
});

test('the last odd product belongs to the right column, below the first row on desktop', () => {
  const mobile = gridWindow(13, 2, gridRowHeight(390, 2), 1200, 844);
  assert.equal(mobile.end, 7);
  assert.equal(mobile.leftEnd, 6);
  const desktop = gridWindow(13, 5, gridRowHeight(1280, 5), 0, 844);
  assert.equal(desktop.end, 3);
  assert.equal(desktop.leftEnd, 0);
});

test('rapid filtering, resizing and a long list keep bounded ranges', () => {
  for (const count of [0, 1, 2, 15, 10000]) {
    for (const columns of [2, 5]) {
      const height = gridRowHeight(columns === 2 ? 390 : 1150, columns);
      for (const top of [-200, 0, 3500, 1000000]) {
        const { start, end, leftStart, leftEnd } = gridWindow(count, columns, height, top, 844);
        assert.ok(0 <= start && start <= end && end <= Math.ceil(count / columns));
        assert.ok(0 <= leftStart && leftStart <= leftEnd && leftEnd <= Math.floor(count / columns));
        assert.ok(end - start <= 12 && leftEnd - leftStart <= 12);
      }
    }
  }
});
