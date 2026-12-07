import test from 'node:test';
import assert from 'node:assert/strict';
import { canEditPeople, canOpenShopAdminSection, isShopAdminForAccount } from '../src/lib/adminPermissions.js';
import { openedPeopleFromShop, SHOP_PEOPLE_LINK } from '../src/lib/shopSession.js';

test('a Shop admin session is valid only for its own catalog account', () => {
  const superAdmin = { phone: '+380000000001', canShop: true, canPeople: true, isSuper: true };
  const shopAdmin = { phone: '+380000000002', canShop: true, isSuper: false };
  const peopleAdmin = { phone: '+380000000003', canShop: false, canPeople: true };

  assert.equal(isShopAdminForAccount(null, superAdmin.phone), false);
  assert.equal(isShopAdminForAccount(superAdmin, ''), false);
  assert.equal(isShopAdminForAccount(superAdmin, '+380000000004'), false);
  assert.equal(isShopAdminForAccount(superAdmin, superAdmin.phone), true);
  assert.equal(isShopAdminForAccount(shopAdmin, shopAdmin.phone), true);
  assert.equal(isShopAdminForAccount(peopleAdmin, peopleAdmin.phone), false);
});

test('Shop settings sections require super admin while delegated work remains available', () => {
  for (const section of ['title', 'section-order', 'admins']) {
    assert.equal(canOpenShopAdminSection(section, false), false);
    assert.equal(canOpenShopAdminSection(section, true), true);
  }

  for (const section of ['details', 'visibility', 'orders']) {
    assert.equal(canOpenShopAdminSection(section, false), true);
  }
});

test('the People shortcut stays read-only with or without an existing editor session', () => {
  const shop = 'https://example.com/telegram-shop/';
  const fromShop = openedPeopleFromShop(new URL(SHOP_PEOPLE_LINK, shop).href, '');
  const superAdmin = { canPeople: true, isSuper: true };
  const peopleAdmin = { canPeople: true, isSuper: false };

  assert.equal(fromShop, true);
  assert.equal(canEditPeople(null, fromShop), false);
  assert.equal(canEditPeople(superAdmin, fromShop), false);
  assert.equal(canEditPeople(peopleAdmin, fromShop), false);
});

test('People treats existing Shop links as read-only and preserves the dedicated admin entrance', () => {
  const shop = 'https://example.com/telegram-shop/';
  const people = `${shop}company/`;
  const peopleAdmin = { canPeople: true, isSuper: false };

  assert.equal(openedPeopleFromShop(people, `${shop}?page=catalog`), true);
  assert.equal(openedPeopleFromShop(people, `${shop}index.html`), true);
  assert.equal(openedPeopleFromShop('http://localhost:5173/company/', 'http://localhost:5173/'), true);
  assert.equal(openedPeopleFromShop(people, 'https://other.example/telegram-shop/'), false);
  assert.equal(canEditPeople(peopleAdmin, openedPeopleFromShop(people, `${people}admin/`)), true);
});
