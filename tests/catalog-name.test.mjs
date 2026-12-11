import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCatalogFullName } from '../src/lib/catalogName.js';

test('catalog registration requires two words with at least three letters each', () => {
  for (const input of ['', '   ', 'Олена', 'Олена-Коваль', 'Іван П.', 'Іван Лі', 'Іван 123', 'Іван ʼʼʼ']) {
    assert.equal(normalizeCatalogFullName(input), '', input);
  }
});

test('catalog registration keeps valid name parts and normalizes spaces', () => {
  assert.equal(normalizeCatalogFullName('  Іван\t\u00a0Коваль  '), 'Іван Коваль');
  assert.equal(normalizeCatalogFullName('Мар’яна Бондар-Коваль'), 'Мар’яна Бондар-Коваль');
  assert.equal(normalizeCatalogFullName('Анна де Вріс'), 'Анна де Вріс');
  assert.equal(normalizeCatalogFullName('Олена Коваль Іванівна'), 'Олена Коваль Іванівна');
});
