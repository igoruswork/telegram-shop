import test from 'node:test';
import assert from 'node:assert/strict';
import { canOpenShopAdminSection, isShopAdminForAccount } from '../src/lib/adminPermissions.js';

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
