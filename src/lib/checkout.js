// A retry after a lost response must reuse the same ID, including after reload.
// Changing the basket or completing checkout starts a new attempt.
const pending = new Set();

function signature(items) {
  return JSON.stringify(items.map(({ id, qty, price }) => [String(id), Number(qty), Number(price)]));
}

function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  // Older WebViews and local HTTP previews may only expose getRandomValues.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

function checkoutId(storageKey, items) {
  const key = `${storageKey}:checkout`;
  const basket = signature(items);
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved?.basket === basket && saved.id) return saved.id;
  } catch { /* Browser storage may be unavailable. */ }

  const id = newId();
  try {
    localStorage.setItem(key, JSON.stringify({ id, basket }));
  } catch { /* The in-flight guard still works for this visit. */ }
  return id;
}

export function saveCart(key, items, { confirmed = false } = {}) {
  try {
    if (items.length) {
      localStorage.setItem(key, JSON.stringify(items));
    } else {
      localStorage.removeItem(key);
    }
    if (!items.length || confirmed) localStorage.removeItem(`${key}:checkout`);
  } catch { /* The in-memory basket still works in private mode. */ }
}

// The drawer can be closed with browser Back while the order is in flight.
export async function submitCheckout(key, items, send) {
  if (pending.has(key)) throw new Error('Замовлення вже надсилається.');
  pending.add(key);
  try {
    return await send(checkoutId(key, items));
  } finally {
    pending.delete(key);
  }
}

export function remainingCart(current, ordered) {
  const quantities = new Map(ordered.map((item) => [item.id, item.qty]));
  return current.map((item) => ({
    ...item, qty: item.qty - (quantities.get(item.id) || 0),
  })).filter((item) => item.qty > 0);
}

export async function insertOrderOnce(db, order, id = newId()) {
  const insert = (row) => db.from('orders').insert(row).select().single();
  const result = await insert({ ...order, checkout_id: id });
  if (!result.error) return result;

  // Only a definitive schema rejection is safe to retry on a pre-migration DB.
  if (result.error.code === 'PGRST204' && result.error.message?.includes('checkout_id')) {
    return insert(order);
  }
  if (result.error.code !== '23505') return result;

  // A previous request may have committed before its response was lost.
  const existing = await db.from('orders').select('id, phone, last_name, items, total')
    .eq('checkout_id', id).eq('phone', order.phone).maybeSingle();
  if (existing.data && Array.isArray(existing.data.items)
    && signature(existing.data.items) === signature(order.items)
    && Number(existing.data.total) === order.total) return existing;
  return result;
}
