const superOnlyShopSections = new Set(['title', 'admins', 'section-order']);

export function isShopAdminForAccount(session, phone) {
  return Boolean(phone) && session?.phone === phone && session.canShop === true;
}

export function canOpenShopAdminSection(section, isSuperAdmin) {
  return isSuperAdmin === true || !superOnlyShopSections.has(section);
}

export function canEditPeople(session, fromShop) {
  return !fromShop && session?.canPeople === true;
}
