export const MOBILE_COLUMNS = 2;
export const DESKTOP_COLUMNS = 5;
export const PEOPLE_CARD_HEIGHT = 132;
const MOBILE_GAP = 12;
export const LEFT_OFFSET = PEOPLE_CARD_HEIGHT + MOBILE_GAP;
const OVERSCAN = 4;

export function gridRowHeight(width, columns) {
  const desktop = columns === DESKTOP_COLUMNS;
  const gap = desktop ? 16 : MOBILE_GAP;
  const padding = desktop ? 48 : 32;
  const cardWidth = Math.max(120, (width - padding - gap * (columns - 1)) / columns);
  return Math.ceil(cardWidth / 1.22 + (desktop ? 164 : 168));
}

// The left mobile column starts below People. Only row boundaries affect React.
export function gridWindow(count, columns, rowHeight, top, height) {
  const mobile = columns === MOBILE_COLUMNS;
  const rows = Math.ceil(count / columns);
  const leftRows = mobile ? Math.floor(count / columns) : 0;
  const bottom = Math.max(0, top + height);
  const start = (offset) => Math.max(0, Math.floor((top - offset) / rowHeight) - OVERSCAN);
  const end = (offset) => Math.ceil((bottom - offset) / rowHeight) + OVERSCAN;
  return {
    columns, rowHeight,
    start: Math.min(rows, start(0)),
    end: Math.min(rows, end(0)),
    leftStart: Math.min(leftRows, start(LEFT_OFFSET)),
    leftEnd: Math.min(leftRows, end(LEFT_OFFSET)),
  };
}
