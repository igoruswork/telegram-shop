export const CATALOG_NAME_REQUIREMENT = 'Введіть ім’я та прізвище. Мінімум 3 літери в кожному.';

export function normalizeCatalogFullName(value) {
  const name = String(value ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
  let completeWords = 0;

  for (const word of name.split(' ')) {
    const parts = word.split(/['’ʼ‐‑-]/u);
    if (!parts.every((part) => /^\p{L}[\p{L}\p{M}]*$/u.test(part))) return '';
    if ((parts.join('').match(/\p{L}/gu) || []).length >= 3) completeWords += 1;
  }

  return completeWords >= 2 ? name : '';
}
