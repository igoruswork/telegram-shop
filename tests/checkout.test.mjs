import test from 'node:test';
import assert from 'node:assert/strict';
import { insertOrderOnce, remainingCart, saveCart, submitCheckout } from '../src/lib/checkout.js';

const items = [{ id: 42, qty: 2, price: 15 }];
const order = { phone: 'test', items, total: 30 };

function mockStorage(t) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  });
  return values;
}

test('a failed checkout retains the cart and the same retry ID until confirmation', async (t) => {
  const storage = mockStorage(t);
  saveCart('basket', items);
  let attempt;
  await assert.rejects(submitCheckout('basket', items, async (id) => {
    attempt = id;
    throw new Error('Offline');
  }), /Offline/);
  assert.deepEqual(JSON.parse(storage.get('basket')), items);
  assert.equal(await submitCheckout('basket', items, (id) => id), attempt);
  saveCart('basket', remainingCart(items, items), { confirmed: true });
  assert.equal(storage.has('basket'), false);
  assert.equal(storage.has('basket:checkout'), false);
  assert.notEqual(await submitCheckout('basket', items, (id) => id), attempt);
});

test('only one pending request per basket, even when reopening the drawer', async (t) => {
  mockStorage(t);
  let resolve;
  const request = submitCheckout('a', items, () => new Promise((done) => { resolve = done; }));
  await assert.rejects(submitCheckout('a', items, () => assert.fail()), /вже надсилається/);
  assert.ok(await submitCheckout('b', items, (id) => id));
  resolve(order);
  assert.equal(await request, order);
});

test('confirmation keeps products added later and retires the old checkout ID', async (t) => {
  mockStorage(t);
  const added = { id: 3, qty: 1, price: 2 };
  const current = [{ ...items[0], qty: 4 }, added];
  assert.deepEqual(remainingCart(current, items), [...items, added]);
  const id = await submitCheckout('a', items, (value) => value);
  saveCart('a', items, { confirmed: true });
  const next = await submitCheckout('a', items, (value) => value);
  assert.notEqual(next, id);
  assert.notEqual(await submitCheckout('a', current, (value) => value), next);
});

function mockOrders(error, existing) {
  const writes = [];
  const filters = {};
  const db = {
    from(name) { assert.equal(name, 'orders'); return this; },
    insert(row) { writes.push(row); return this; },
    select() { return this; },
    single() { return writes.length === 1 ? { error } : { data: order }; },
    eq(column, value) { filters[column] = value; return this; },
    maybeSingle() { return { data: existing }; },
  };
  return { db, writes, filters };
}

test('duplicate IDs only confirm a matching order for the same phone', async () => {
  const conflict = { code: '23505' };
  const { db, writes, filters } = mockOrders(conflict, order);
  assert.equal((await insertOrderOnce(db, order, 'abc')).data, order);
  assert.deepEqual(writes, [{ ...order, checkout_id: 'abc' }]);
  assert.deepEqual(filters, { checkout_id: 'abc', phone: order.phone });
  for (const row of [null, { ...order, total: 1 }, { ...order, items: [] }]) {
    const other = mockOrders(conflict, row);
    assert.equal((await insertOrderOnce(other.db, order, 'abc')).error, conflict);
  }
});

test('only an explicitly missing checkout_id allows a legacy insert', async () => {
  const old = mockOrders({ code: 'PGRST204', message: 'Missing checkout_id column' });
  assert.equal((await insertOrderOnce(old.db, order, 'id')).data, order);
  assert.deepEqual(old.writes, [{ ...order, checkout_id: 'id' }, order]);
  for (const error of [{ message: 'Timeout' }, { code: 'PGRST204', message: 'Missing phone' }]) {
    const { db, writes } = mockOrders(error);
    assert.equal((await insertOrderOnce(db, order, 'id')).error, error);
    assert.equal(writes.length, 1);
  }
});
