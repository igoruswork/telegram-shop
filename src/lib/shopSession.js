import { isPhoneComplete, normalizePhoneInput } from './phone.js';

export const USER_STORAGE_KEY = 'telegram-shop-user';
export const SHOP_PEOPLE_LINK = './company/?from=shop';

export function loadStoredUser() {
  try {
    const raw = localStorage.getItem(USER_STORAGE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw);
    const phone = normalizePhoneInput(parsed?.phone);
    const lastName = String(parsed?.lastName || parsed?.last_name || '').trim();

    if (!isPhoneComplete(phone) || !lastName) return null;

    return {
      phone,
      lastName,
    };
  } catch {
    return null;
  }
}

export function openedPeopleFromShop(href, referrer) {
  const page = new URL(href);
  if (page.searchParams.get('from') === 'shop') return true;

  // Links already loaded by older Shop tabs point to People without the marker.
  const shop = new URL('../', page).href;
  const previous = referrer.split(/[?#]/, 1)[0];
  return previous === shop || previous === `${shop}index.html` || previous === shop.slice(0, -1);
}
