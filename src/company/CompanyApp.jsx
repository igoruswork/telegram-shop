import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icons';
import {
  UNIT_COLORS,
  addNode,
  brandList,
  buildIndex,
  countPeople,
  displayName,
  dutyLines,
  emptyNode,
  formatBirthday,
  formatPhone,
  getAncestors,
  getDescendantIds,
  initials,
  insertAbove,
  isBirthdayToday,
  isBlank,
  isGroup,
  normalizeCount,
  normalizeHired,
  formatHired,
  workAnniversary,
  celebrationsToday,
  totalPeople,
  inkOn,
  matchesQuery,
  moveSibling,
  normalizeBirthday,
  normalizeDoc,
  PHOTO_MAX_LENGTH,
  phoneHref,
  removeNode,
  resolveColor,
  siblingPosition,
  telegramHandle,
  updateNode,
} from './model';
import { fetchRemote, isRemoteEnabled, readCache, saveDoc, seedDoc, writeCache } from './storage';
import { useAdminSession } from '../lib/adminAccess';
import { canEditPeople } from '../lib/adminPermissions';
import { openedPeopleFromShop } from '../lib/shopSession';
import { copyToClipboard } from '../lib/clipboard';
import { plannedStructure } from './planned';

const VIEW_KEY = 'company-structure:view';
const HISTORY_LIMIT = 40;
const TOP_LEADERSHIP_ORDER = ['Каган Олександр', 'Каган Марина', 'Халипа Олена'];

// Dev server only: /company/?top shows the planned structure (see
// planned.js) on top of the live data, without saving anything.
const PREVIEW_TOP = import.meta.env.DEV && new URLSearchParams(window.location.search).has('top');
// Dev server only: /company/?date=10.11.2026 shows the page as on that day.
const PREVIEW_DATE = (() => {
  if (!import.meta.env.DEV) return null;
  const match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(new URLSearchParams(window.location.search).get('date') || '');
  return match ? new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1])) : null;
})();
const prepareDoc = (doc) => (PREVIEW_TOP ? plannedStructure(doc) : doc);

function readPref(key, fallback) {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function writePref(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

// telegram-web-app.js also loads in a normal browser, where it reports
// platform "unknown" and a hard-coded light colour scheme.
function telegramApp() {
  const tg = window.Telegram?.WebApp;
  return tg && (tg.initData || (tg.platform && tg.platform !== 'unknown')) ? tg : null;
}

const THEME_COLORS = { light: '#eef5fb', dark: '#0d1520' };

function useTheme() {
  useEffect(() => {
    const tg = telegramApp();
    const apply = () => {
      const scheme = tg?.colorScheme
        || (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      document.documentElement.dataset.theme = scheme;
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[scheme] || THEME_COLORS.light);
    };
    apply();
    tg?.onEvent?.('themeChanged', apply);
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    media?.addEventListener?.('change', apply);
    return () => {
      tg?.offEvent?.('themeChanged', apply);
      media?.removeEventListener?.('change', apply);
    };
  }, []);
}

function openTelegram(handle) {
  const link = `https://t.me/${handle}`;
  const tg = window.Telegram?.WebApp;
  try {
    if (tg?.openTelegramLink && tg.platform && tg.platform !== 'unknown') {
      tg.openTelegramLink(link);
      return;
    }
  } catch {
    // fall back to a new tab
  }
  window.open(link, '_blank', 'noopener');
}

function haptic(type = 'light') {
  try {
    window.Telegram?.WebApp?.HapticFeedback?.impactOccurred(type);
  } catch {
    // ignore
  }
}

// ─── Small building blocks ──────────────────────────────────

// Unit colour plus a text colour that stays readable on top of it.
function tone(color) {
  return { '--c': color, '--ink': inkOn(color) };
}

const PARTY_COLORS = ['#f43f5e', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899'];
const partyColor = (i) => PARTY_COLORS[i % PARTY_COLORS.length];

// Birthday decoration: balloons float up from the card, two party poppers
// shoot confetti from its top corners and streamers unroll below it.
function pluralYears(count) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'рік';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'роки';
  return 'років';
}

// Work anniversary: a ribbon with the years and stars twinkling around the card.
function Jubilee({ years }) {
  return (
    <span className="co-jubilee" aria-hidden="true">
      <span className="co-jubilee-ribbon">🏆 {years} {pluralYears(years)} з нами</span>
      {Array.from({ length: 8 }, (_, i) => (
        <i
          key={i}
          className="co-star"
          style={{ '--x': `${4 + ((i * 29) % 92)}%`, '--y': `${i % 2 ? -14 : 86 + ((i * 7) % 22)}%`, '--d': `${i * 0.45}s`, '--s': 0.7 + (i % 3) * 0.25 }}
        >
          ★
        </i>
      ))}
    </span>
  );
}

function Party() {
  return (
    <span className="co-party" aria-hidden="true">
      {Array.from({ length: 6 }, (_, i) => (
        <i
          key={`b${i}`}
          className="co-balloon"
          style={{ '--k': partyColor(i), '--x': `${6 + i * 17}%`, '--sway': `${(i % 2 ? -1 : 1) * (10 + i * 3)}px`, '--d': `${(i * 0.9) % 5}s` }}
        />
      ))}
      {Array.from({ length: 20 }, (_, i) => {
        const left = i % 2 === 0;
        const spread = 18 + ((i * 37) % 90);
        return (
          <i
            key={`c${i}`}
            className={`co-confetti ${left ? 'is-left' : 'is-right'} ${i % 3 === 0 ? 'is-round' : ''}`}
            style={{
              '--k': partyColor(i + 2),
              '--dx': `${(left ? 1 : -1) * spread}px`,
              '--dy': `${-(26 + ((i * 53) % 64))}px`,
              '--r': `${(i % 2 ? -1 : 1) * (240 + i * 31)}deg`,
              '--d': `${(i % 5) * 0.05}s`,
            }}
          />
        );
      })}
      {Array.from({ length: 4 }, (_, i) => (
        <svg
          key={`s${i}`}
          className="co-streamer"
          viewBox="0 0 14 58"
          width="14"
          height="58"
          style={{ '--k': partyColor(i * 2 + 1), '--x': `${14 + i * 24}%`, '--d': `${0.3 + i * 0.25}s` }}
        >
          <path d="M7 1c8 5 8 9 0 14s-8 9 0 14 8 9 0 14-8 9 0 14" pathLength="100" />
        </svg>
      ))}
      <span className="co-popper is-left">🎉</span>
      <span className="co-popper is-right">🎉</span>
    </span>
  );
}

function Avatar({ node, color, size = 40 }) {
  const label = node.type === 'unit' ? null : isGroup(node) ? String(node.count) : initials(node.name);
  return (
    <span
      className={`co-avatar ${node.type === 'unit' ? 'is-unit' : ''} ${isGroup(node) ? 'is-group' : ''} ${node.photo ? 'has-photo' : ''}`}
      style={{ ...tone(color), width: size, height: size, fontSize: size * 0.36 }}
      aria-hidden="true"
    >
      {node.photo && node.type !== 'unit' && !isGroup(node)
        ? <img src={node.photo} alt="" loading="lazy" draggable="false" />
        : label || <Icon name={node.type === 'unit' ? 'users' : isBlank(node) ? 'user' : 'briefcase'} size={size * 0.48} />}
    </span>
  );
}

function IconButton({ icon, label, onClick, active, className = '', disabled, size = 18 }) {
  return (
    <button
      type="button"
      className={`co-icon-btn ${active ? 'is-active' : ''} ${className}`}
      onClick={onClick}
      aria-label={label}
      title={label}
      disabled={disabled}
    >
      <Icon name={icon} size={size} />
    </button>
  );
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([hidden]), select:not([disabled]), textarea:not([disabled])';

// Modal behaviour shared by sheets and dialogs: Escape closes the top-most
// layer only, Tab stays inside it, and focus returns to the opener on close.
function useModal(open, onClose) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    const el = ref.current;
    const opener = document.activeElement;
    if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });

    const onKey = (event) => {
      const layers = document.querySelectorAll('[data-co-modal]');
      if (!el || layers[layers.length - 1] !== el) return;
      if (event.key === 'Escape') {
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = [...el.querySelectorAll(FOCUSABLE)].filter((item) => item.offsetParent !== null);
      if (!items.length) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !el.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !el.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (opener?.isConnected) opener.focus?.({ preventScroll: true });
    };
  }, [open]);

  return ref;
}

function Sheet({ open, onClose, title, children, wide, footer }) {
  const ref = useModal(open, onClose);

  if (!open) return null;
  return (
    <div className="co-overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        ref={ref}
        className={`co-sheet ${wide ? 'is-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        data-co-modal
      >
        <div className="co-sheet-grip" />
        <div className="co-sheet-head">
          <h2>{title}</h2>
          <IconButton icon="close" label="Закрити" onClick={onClose} />
        </div>
        <div className="co-sheet-body">{children}</div>
        {footer ? <div className="co-sheet-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

// A short note on entry: who has a birthday or a work anniversary today.
// It does not block the page and goes away by itself.
const HOLIDAYS_MS = 12000;
function Holidays({ items, doc, onOpen, onClose }) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return undefined;
    const timer = setTimeout(onClose, HOLIDAYS_MS);
    return () => clearTimeout(timer);
  }, [paused, onClose]);

  return (
    <aside
      className="co-holidays"
      aria-label="Свята сьогодні"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <Party />
      <div className="co-holidays-head">
        <strong>Сьогодні святкуємо 🎉</strong>
        <button type="button" className="co-icon-btn" onClick={onClose} aria-label="Закрити">
          <Icon name="close" size={16} />
        </button>
      </div>
      <ul>
        {items.map(({ node, birthday, years }) => {
          const color = resolveColor(doc, node.id);
          return (
            <li key={node.id}>
              <button type="button" className="co-holiday" style={tone(color)} onClick={() => { onClose(); onOpen(node.id); }}>
                <Avatar node={node} color={color} size={52} />
                <span className="co-card-text">
                  <span className="co-card-name">{displayName(node)}</span>
                  <span className="co-card-title">
                    {[birthday ? '🎂 День народження' : '', years ? `🏆 ${years} ${pluralYears(years)} у компанії` : ''].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {paused ? null : <span className="co-holidays-timer" style={{ animationDuration: `${HOLIDAYS_MS}ms` }} />}
    </aside>
  );
}

function Dialog({ onClose, title, children }) {
  const ref = useModal(true, onClose);
  return (
    <div className="co-overlay is-center" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div ref={ref} className="co-dialog" role="alertdialog" aria-modal="true" aria-label={title} tabIndex={-1} data-co-modal>
        <h3>{title}</h3>
        {children}
      </div>
    </div>
  );
}

// ─── Tree (org chart) view ──────────────────────────────────

function OrgCard({ node, ctx, compact }) {
  const { doc, index, editMode, onOpen, onAdd, onEdit } = ctx;
  const color = resolveColor(doc, node.id);
  const isRoot = !node.parentId;
  const kids = index.children.get(node.id) || [];
  const people = node.type === 'unit' ? countPeople(doc, node.id) : kids.length;
  const highlight = ctx.highlightId === node.id;
  const party = isBirthdayToday(node, ctx.today);
  const jubilee = workAnniversary(node, ctx.today);

  return (
    <div
      className={[
        'co-card',
        node.type === 'unit' ? 'is-unit' : 'is-person',
        isRoot ? 'is-root' : '',
        compact ? 'is-compact' : '',
        isBlank(node) ? 'is-blank' : '',
        isGroup(node) ? 'is-group' : '',
        party ? 'has-party' : '',
        jubilee ? 'has-jubilee' : '',
        node.large && !isRoot && !compact ? 'is-large' : '',
        highlight ? 'is-highlight' : '',
      ].join(' ')}
      style={tone(color)}
      data-node-id={node.id}
      title={party ? 'Сьогодні день народження' : jubilee ? `Сьогодні ${jubilee} ${pluralYears(jubilee)} у компанії` : undefined}
    >
      {party ? <Party /> : null}
      {jubilee ? <Jubilee years={jubilee} /> : null}
      <button type="button" className="co-card-main" onClick={() => onOpen(node.id)}>
        {node.type === 'unit' ? (
          <>
            <span className="co-unit-icon"><Icon name="users" size={16} /></span>
            <span className="co-card-text">
              <span className="co-card-name">{node.title || 'Без назви'}</span>
              <span className="co-card-title">{people} {pluralPeople(people)}</span>
            </span>
          </>
        ) : (
          <>
            <Avatar node={node} color={color} size={isRoot ? 48 : compact ? 34 : node.large ? 56 : 40} />
            <span className="co-card-text">
              <span className="co-card-name">{displayName(node)}</span>
              <span className="co-card-title">
                {roleLine(node) || '—'}<LeadershipBadge node={node} />
              </span>
              {!compact && node.brands ? <span className="co-card-brands">{node.brands}</span> : null}
            </span>
          </>
        )}
      </button>
      {editMode ? (
        <div className="co-card-actions">
          <IconButton icon="plus" label="Додати підлеглого" size={14} onClick={() => onAdd(node.id)} />
          <IconButton icon="edit" label="Редагувати" size={14} onClick={() => onEdit(node.id)} />
        </div>
      ) : null}
    </div>
  );
}

// Second line of a person card: role, "19 людей" for a shared card, or a placeholder note.
function roleLine(node) {
  if (isGroup(node)) return `${node.count} ${pluralPeople(node.count)}`;
  return isBlank(node) ? 'не заповнено' : node.title;
}

function isLeadership(node) {
  return node.type === 'person' && (node.head || TOP_LEADERSHIP_ORDER.includes(node.name));
}

function LeadershipBadge({ node }) {
  if (!isLeadership(node)) return null;
  return <>{' '}<span className="co-tag">керівництво</span></>;
}

function pluralPeople(count) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'людина';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'людини';
  return 'людей';
}

// People flagged as unit heads (leads, co-owners) sit inside the unit's block.
function unitHeads(node, kids, index) {
  if (node.type !== 'unit') return [];
  return kids.filter((kid) => kid.head && kid.type === 'person' && !(index.children.get(kid.id) || []).length);
}

function OrgColumns({ kids, ctx }) {
  // Consecutive leaves share one column to keep the chart narrow.
  const groups = [];
  for (const kid of kids) {
    const leaf = !(ctx.index.children.get(kid.id) || []).length;
    const last = groups[groups.length - 1];
    if (leaf && last?.leaves) last.items.push(kid);
    else groups.push({ leaves: leaf, items: [kid] });
  }

  return groups.map((group) => (
    <div className="co-col" key={group.items[0].id}>
      {group.leaves ? (
        <div className="co-leaf-group">
          {group.items.map((item) => (
            <OrgCard key={item.id} node={item} ctx={ctx} />
          ))}
        </div>
      ) : <OrgBranch node={group.items[0]} ctx={ctx} />}
    </div>
  ));
}

function LeadershipBranches({ kids, directors, ctx }) {
  const others = kids.filter((kid) => !directors.includes(kid));
  const middle = Math.ceil(others.length / 2);
  const before = others.slice(0, middle);
  const after = others.slice(middle);

  return (
    <div className="co-row co-leadership-row">
      <div className="co-leadership-flank co-leadership-flank--left co-row-start">
        <OrgColumns kids={before} ctx={ctx} />
      </div>
      <div className={`co-leadership-pair ${before.length ? '' : 'co-row-start'} ${after.length ? '' : 'co-row-end'}`}>
        {directors.map((director) => (
          <div className="co-col" key={director.id}>
            <OrgBranch node={director} ctx={ctx} />
          </div>
        ))}
      </div>
      <div className="co-leadership-flank co-row-end">
        <OrgColumns kids={after} ctx={ctx} />
      </div>
    </div>
  );
}

function OrgBranch({ node, ctx }) {
  const allKids = ctx.index.children.get(node.id) || [];
  const heads = unitHeads(node, allKids, ctx.index);
  const kids = heads.length ? allKids.filter((kid) => !heads.includes(kid)) : allKids;
  const isLeaf = (child) => !(ctx.index.children.get(child.id) || []).length;

  const card = heads.length ? (
    <div className="co-group" style={tone(resolveColor(ctx.doc, node.id))}>
      <OrgCard node={node} ctx={ctx} />
      <div className="co-heads">
        {heads.map((head) => <OrgCard key={head.id} node={head} ctx={ctx} />)}
      </div>
    </div>
  ) : <OrgCard node={node} ctx={ctx} />;

  if (!kids.length) {
    return <div className="co-branch">{card}</div>;
  }

  if (!node.parentId && ctx.topLeadership.length === TOP_LEADERSHIP_ORDER.length) {
    const [chief, ...directors] = ctx.topLeadership;
    if (heads.includes(chief) && directors.every((director) => kids.includes(director))) {
      return (
        <div className="co-branch">
          {card}
          <LeadershipBranches kids={kids} directors={directors} ctx={ctx} />
        </div>
      );
    }
  }

  // Only leaves below: stack them vertically to keep the chart narrow.
  if (kids.every(isLeaf) && node.parentId) {
    return (
      <div className="co-branch">
        {card}
        <div className="co-stack" style={tone(resolveColor(ctx.doc, node.id))}>
          {kids.map((kid) => (
            <div className="co-stack-item" key={kid.id}>
              <OrgCard node={kid} ctx={ctx} compact />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="co-branch">
      {card}
      <div className="co-row">
        <OrgColumns kids={kids} ctx={ctx} />
      </div>
    </div>
  );
}

// The displayed 100% is 85% of the original canvas size.
const ZOOM_BASE_SCALE = 0.85;
const ZOOM_MIN = 0.3;
const ZOOM_MAX = 1.6;
const clampZoom = (value) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value * 100) / 100));

function TreeView({ ctx, focusId }) {
  const viewportRef = useRef(null);
  const canvasRef = useRef(null);
  const [zoom, setZoom] = useState(1);
  const drag = useRef(null);
  const pinch = useRef(null);
  const centeredLayout = useRef(null);
  const root = ctx.index.root;
  const leadershipReady = ctx.topLeadership.length === TOP_LEADERSHIP_ORDER.length;
  const layoutKey = `${root?.id ?? ''}:${leadershipReady}`;

  const zoomAround = useCallback((nextZoom, clientX, clientY) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    setZoom((current) => {
      const target = clampZoom(nextZoom(current));
      if (target === current) return current;
      const rect = viewport.getBoundingClientRect();
      const px = (clientX ?? rect.left + rect.width / 2) - rect.left;
      const py = (clientY ?? rect.top + rect.height / 2) - rect.top;
      const contentX = (viewport.scrollLeft + px) / current;
      const contentY = (viewport.scrollTop + py) / current;
      requestAnimationFrame(() => {
        viewport.scrollLeft = contentX * target - px;
        viewport.scrollTop = contentY * target - py;
      });
      return target;
    });
  }, []);

  const fit = useCallback(() => {
    const viewport = viewportRef.current;
    const canvas = canvasRef.current;
    if (!viewport || !canvas) return;
    const width = canvas.scrollWidth;
    const height = canvas.scrollHeight;
    const fittedScale = Math.min((viewport.clientWidth - 24) / width, (viewport.clientHeight - 24) / height);
    const next = clampZoom(Math.min(fittedScale / ZOOM_BASE_SCALE, 1));
    setZoom(next);
    requestAnimationFrame(() => {
      viewport.scrollLeft = (width * next * ZOOM_BASE_SCALE - viewport.clientWidth) / 2;
      viewport.scrollTop = 0;
    });
  }, []);

  // Start centred on the root card and keep both directors in view on narrow screens.
  useLayoutEffect(() => {
    if (centeredLayout.current === layoutKey) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    const [left, right] = viewport.querySelectorAll('.co-leadership-pair > .co-col > .co-branch > .co-card');
    if (left && right) {
      const width = right.getBoundingClientRect().right - left.getBoundingClientRect().left;
      const available = viewport.clientWidth - 24;
      if (width > available && available > 0) {
        const next = clampZoom(zoom * available / width);
        if (next < zoom) {
          setZoom(next);
          return;
        }
      }
    }
    viewport.scrollLeft = (viewport.scrollWidth - viewport.clientWidth) / 2;
    centeredLayout.current = layoutKey;
  }, [layoutKey, zoom]);

  // Scroll a searched/selected node into view.
  useEffect(() => {
    if (!focusId) return;
    const viewport = viewportRef.current;
    const card = viewport?.querySelector(`[data-node-id="${CSS.escape(focusId)}"]`);
    if (!card) return;
    const vr = viewport.getBoundingClientRect();
    const cr = card.getBoundingClientRect();
    viewport.scrollTo({
      left: viewport.scrollLeft + cr.left - vr.left - vr.width / 2 + cr.width / 2,
      top: viewport.scrollTop + cr.top - vr.top - vr.height / 3,
      behavior: 'smooth',
    });
  }, [focusId]);

  // Ctrl/⌘ + wheel or trackpad pinch zooms; plain wheel scrolls.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return undefined;
    const onWheel = (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const factor = Math.exp(-event.deltaY * 0.01);
      zoomAround((z) => z * factor, event.clientX, event.clientY);
    };
    viewport.addEventListener('wheel', onWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', onWheel);
  }, [zoomAround]);

  // Two-finger pinch on touch screens.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return undefined;
    const distance = (touches) => Math.hypot(
      touches[0].clientX - touches[1].clientX,
      touches[0].clientY - touches[1].clientY
    );
    const onStart = (event) => {
      if (event.touches.length === 2) pinch.current = { d: distance(event.touches) };
    };
    const onMove = (event) => {
      if (event.touches.length !== 2 || !pinch.current) return;
      event.preventDefault();
      const d = distance(event.touches);
      const ratio = d / pinch.current.d;
      pinch.current.d = d;
      const cx = (event.touches[0].clientX + event.touches[1].clientX) / 2;
      const cy = (event.touches[0].clientY + event.touches[1].clientY) / 2;
      zoomAround((z) => z * ratio, cx, cy);
    };
    const onEnd = () => {
      pinch.current = null;
    };
    viewport.addEventListener('touchstart', onStart, { passive: true });
    viewport.addEventListener('touchmove', onMove, { passive: false });
    viewport.addEventListener('touchend', onEnd);
    return () => {
      viewport.removeEventListener('touchstart', onStart);
      viewport.removeEventListener('touchmove', onMove);
      viewport.removeEventListener('touchend', onEnd);
    };
  }, [zoomAround]);

  // Mouse drag pans the canvas (touch already scrolls natively).
  const onPointerDown = (event) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    if (event.target.closest('button, a, input')) return;
    const viewport = viewportRef.current;
    drag.current = { x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add('is-dragging');
  };
  const onPointerMove = (event) => {
    if (!drag.current) return;
    const viewport = viewportRef.current;
    viewport.scrollLeft = drag.current.left - (event.clientX - drag.current.x);
    viewport.scrollTop = drag.current.top - (event.clientY - drag.current.y);
  };
  const onPointerUp = () => {
    drag.current = null;
    viewportRef.current?.classList.remove('is-dragging');
  };

  return (
    <div className="co-tree-wrap">
      <div
        className="co-tree-viewport"
        ref={viewportRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div className="co-tree-canvas" ref={canvasRef} style={{ zoom: zoom * ZOOM_BASE_SCALE }}>
          {root ? <OrgBranch node={root} ctx={ctx} /> : null}
        </div>
      </div>
      <div className="co-zoom" role="group" aria-label="Масштаб">
        <IconButton icon="zoomOut" label="Зменшити" onClick={() => zoomAround((z) => z - 0.15)} />
        <button type="button" className="co-zoom-value" onClick={() => setZoom(1)} title="Скинути до 100%" aria-label={`Масштаб ${Math.round(zoom * 100)}%. Скинути до 100%`}>
          {Math.round(zoom * 100)}%
        </button>
        <IconButton icon="zoomIn" label="Збільшити" onClick={() => zoomAround((z) => z + 0.15)} />
        <IconButton icon="fit" label="Вмістити все" onClick={fit} />
      </div>
    </div>
  );
}

// ─── List view (mobile friendly) ────────────────────────────

function ListNode({ node, ctx, depth }) {
  const children = ctx.index.children.get(node.id) || [];
  const kids = depth === 0
    ? [...ctx.topLeadership, ...children.filter((child) => !ctx.topLeadership.includes(child))]
    : children;
  const collapsed = ctx.collapsed.has(node.id);
  const color = resolveColor(ctx.doc, node.id);
  const total = node.type === 'unit' ? countPeople(ctx.doc, node.id) : kids.length;

  return (
    <li className={`co-li ${node.type === 'unit' ? 'is-unit' : ''} ${isBlank(node) ? 'is-blank' : ''}`} style={tone(color)}>
      <div
        className={`co-li-row ${ctx.highlightId === node.id ? 'is-highlight' : ''} ${isBirthdayToday(node, ctx.today) ? 'has-party' : ''} ${workAnniversary(node, ctx.today) ? 'has-jubilee' : ''}`}
        data-node-id={node.id}
      >
        {isBirthdayToday(node, ctx.today) ? <Party /> : null}
        {workAnniversary(node, ctx.today) ? <Jubilee years={workAnniversary(node, ctx.today)} /> : null}
        {kids.length ? (
          <button
            type="button"
            className={`co-li-toggle ${collapsed ? '' : 'is-open'}`}
            onClick={() => ctx.toggle(node.id)}
            aria-label={collapsed ? 'Розгорнути' : 'Згорнути'}
            aria-expanded={!collapsed}
          >
            <Icon name="chevron" size={16} />
          </button>
        ) : (
          <span className="co-li-toggle is-empty" />
        )}
        <button type="button" className="co-li-main" onClick={() => ctx.onOpen(node.id)}>
          {node.type === 'unit' ? (
            <span className="co-unit-icon"><Icon name="users" size={16} /></span>
          ) : (
            <Avatar node={node} color={color} size={depth === 0 ? 44 : 38} />
          )}
          <span className="co-card-text">
            <span className="co-card-name">{displayName(node)}</span>
            <span className="co-card-title">
              {node.type === 'unit' ? `${total} ${pluralPeople(total)}` : roleLine(node)}
              <LeadershipBadge node={node} />
            </span>
          </span>
          {node.type !== 'unit' && kids.length ? <span className="co-badge">{kids.length}</span> : null}
        </button>
        {ctx.editMode ? (
          <div className="co-li-actions">
            <IconButton icon="plus" label="Додати підлеглого" size={15} onClick={() => ctx.onAdd(node.id)} />
            <IconButton icon="edit" label="Редагувати" size={15} onClick={() => ctx.onEdit(node.id)} />
          </div>
        ) : null}
      </div>
      {kids.length && !collapsed ? (
        <ul className="co-ul">
          {kids.map((kid) => (
            <ListNode key={kid.id} node={kid} ctx={ctx} depth={depth + 1} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function ListView({ ctx }) {
  const root = ctx.index.root;
  return (
    <div className="co-list-wrap">
      <div className="co-list-tools">
        <button type="button" className="co-link-btn" onClick={ctx.expandAll}>Розгорнути все</button>
        <button type="button" className="co-link-btn" onClick={ctx.collapseAll}>Згорнути все</button>
      </div>
      <ul className="co-ul is-root">{root ? <ListNode node={root} ctx={ctx} depth={0} /> : null}</ul>
    </div>
  );
}

// ─── Search results ─────────────────────────────────────────

// Wraps the matched part of `text` in <mark>.
function Highlight({ text, query }) {
  const value = text || '';
  const at = query ? value.toLowerCase().indexOf(query) : -1;
  if (at < 0) return value;
  return (
    <>
      {value.slice(0, at)}
      <mark>{value.slice(at, at + query.length)}</mark>
      {value.slice(at + query.length)}
    </>
  );
}

const SNIPPET_FIELDS = [
  ['brands', 'Бренди'],
  ['duties', 'Питання'],
  ['telegram', 'Telegram'],
  ['email', 'Пошта'],
  ['phone', 'Телефон'],
];

// When the match is in a field the row does not show, quote it.
function matchSnippet(node, q) {
  if (`${node.name} ${node.title}`.toLowerCase().includes(q)) return null;
  for (const [field, label] of SNIPPET_FIELDS) {
    const line = String(node[field] || '').split('\n').find((l) => l.toLowerCase().includes(q));
    if (!line) continue;
    const at = line.toLowerCase().indexOf(q);
    const start = Math.max(0, at - 24);
    return { label, text: `${start ? '…' : ''}${line.slice(start, at + q.length + 48).trim()}` };
  }
  return null;
}

function pluralResults(count) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'результат';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'результати';
  return 'результатів';
}

function SearchResults({ doc, query, onOpen, onClear }) {
  const q = query.trim().toLowerCase();
  const results = doc.nodes.filter((node) => matchesQuery(node, query));
  if (!results.length) {
    return (
      <div className="co-empty">
        <span className="co-empty-icon"><Icon name="search" size={24} /></span>
        <p><strong>Нічого не знайдено</strong></p>
        <p>За запитом «{query.trim()}» немає збігів. Спробуйте ім'я, посаду або бренд.</p>
        <button type="button" className="co-btn" onClick={onClear}>Очистити пошук</button>
      </div>
    );
  }
  return (
    <div className="co-results">
      <p className="co-results-count" role="status">{results.length} {pluralResults(results.length)}</p>
      {results.map((node) => {
        const color = resolveColor(doc, node.id);
        const path = getAncestors(doc, node.id)
          .filter((a) => a.type === 'unit')
          .map((a) => a.title)
          .join(' › ');
        const snippet = matchSnippet(node, q);
        return (
          <button key={node.id} type="button" className="co-result" onClick={() => onOpen(node.id)} style={tone(color)}>
            <Avatar node={node} color={color} size={40} />
            <span className="co-card-text">
              <span className="co-card-name">
                <Highlight text={displayName(node)} query={q} />
              </span>
              <span className="co-card-title">
                {node.type === 'unit' ? 'Підрозділ' : isGroup(node) || isBlank(node) ? roleLine(node) : <Highlight text={node.title} query={q} />}
                <LeadershipBadge node={node} />
              </span>
              {snippet ? (
                <span className="co-card-brands">{snippet.label}: <Highlight text={snippet.text} query={q} /></span>
              ) : path ? <span className="co-card-brands">{path}</span> : null}
            </span>
            <Icon name="chevron" size={16} className="co-muted" />
          </button>
        );
      })}
    </div>
  );
}

// ─── Details sheet ──────────────────────────────────────────

function ContactRow({ icon, label, value, href, onClick, onCopy }) {
  if (!value) return null;
  const content = (
    <>
      <span className="co-contact-icon"><Icon name={icon} size={18} /></span>
      <span className="co-contact-text">
        <span className="co-contact-label">{label}</span>
        <span className="co-contact-value">{value}</span>
      </span>
    </>
  );
  return (
    <div className="co-contact">
      {onClick ? (
        <button type="button" className="co-contact-main" onClick={onClick}>{content}</button>
      ) : (
        <a className="co-contact-main" href={href}>{content}</a>
      )}
      <IconButton icon="copy" label={`Скопіювати: ${label}`} onClick={onCopy} />
    </div>
  );
}

function NodeDetails({ doc, nodeId, today, onOpen, onEdit, onAdd, onAddBlank, onAddAbove, onDelete, onMove, editMode, notify }) {
  const index = useMemo(() => buildIndex(doc), [doc]);
  const node = index.byId.get(nodeId);
  if (!node) return null;
  const color = resolveColor(doc, node.id);
  const ancestors = getAncestors(doc, node.id);
  // Reports to the nearest person above, or to the heads of the parent unit.
  const showManagers = node.type === 'person' && !isLeadership(node);
  const parent = index.byId.get(node.parentId);
  const boss = showManagers ? [...ancestors].reverse().find((a) => a.type === 'person') : null;
  const unitBosses = showManagers && parent
    ? unitHeads(parent, index.children.get(parent.id) || [], index).filter((h) => !isBlank(h))
    : [];
  const managers = unitBosses.length ? unitBosses : boss ? [boss] : [];
  const kids = index.children.get(node.id) || [];
  const handle = telegramHandle(node.telegram);
  const lines = dutyLines(node.duties);
  const brands = brandList(node.brands);
  const { index: pos, total } = siblingPosition(doc, node.id);

  const copy = async (value, what) => {
    try {
      await copyToClipboard(value);
      notify(`${what} скопійовано`);
    } catch {
      notify('Не вдалося скопіювати');
    }
  };

  return (
    <div className="co-details" style={tone(color)}>
      <div className={`co-details-hero ${isBirthdayToday(node, today) ? 'has-party' : ''} ${workAnniversary(node, today) ? 'has-jubilee' : ''}`}>
        {isBirthdayToday(node, today) ? <Party /> : null}
        {workAnniversary(node, today) ? <Jubilee years={workAnniversary(node, today)} /> : null}
        <Avatar node={node} color={color} size={64} />
        <div>
          <div className="co-details-name">{displayName(node)}</div>
          <div className="co-details-title">
            {node.type === 'unit'
              ? `Підрозділ · ${countPeople(doc, node.id)} ${pluralPeople(countPeople(doc, node.id))}`
              : isBlank(node) ? 'Картку ще не заповнено' : isGroup(node) ? `Загальна картка · ${roleLine(node)}` : node.title}
            <LeadershipBadge node={node} />
          </div>
          {node.type === 'person' && node.birthday ? (
            <div className={`co-birthday ${isBirthdayToday(node, today) ? 'is-today' : ''}`}>
              <Icon name="cake" size={15} />
              {isBirthdayToday(node, today) ? `Сьогодні день народження 🎉` : `День народження: ${formatBirthday(node.birthday)}`}
            </div>
          ) : null}
          {node.type === 'person' && node.hired ? (
            <div className={`co-birthday co-hired ${workAnniversary(node, today) ? 'is-today' : ''}`}>
              <Icon name="briefcase" size={15} />
              {workAnniversary(node, today)
                ? `Сьогодні ${workAnniversary(node, today)} ${pluralYears(workAnniversary(node, today))} у компанії 🏆`
                : `У компанії з ${formatHired(node.hired)}`}
            </div>
          ) : null}
          {ancestors.length ? (
            <div className="co-crumbs">
              {ancestors.map((a) => (
                <button key={a.id} type="button" onClick={() => onOpen(a.id)}>
                  {displayName(a)}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {brands.length ? (
        <div className="co-section">
          <div className="co-section-title">Бренди</div>
          <div className="co-chips">
            {brands.map((brand) => <span key={brand} className="co-chip">{brand}</span>)}
          </div>
        </div>
      ) : null}

      {node.type === 'person' && (handle || node.phone || node.email) ? (
        <div className="co-section">
          <div className="co-section-title">Контакти</div>
          <div className="co-contacts">
            <ContactRow
              icon="telegram"
              label="Telegram"
              value={handle ? `@${handle}` : ''}
              onClick={() => openTelegram(handle)}
              onCopy={() => copy(`@${handle}`, 'Telegram')}
            />
            <ContactRow
              icon="phone"
              label="Телефон"
              value={formatPhone(node.phone)}
              href={phoneHref(node.phone)}
              onCopy={() => copy(node.phone, 'Телефон')}
            />
            <ContactRow
              icon="mail"
              label="Пошта"
              value={node.email}
              href={`mailto:${node.email}`}
              onCopy={() => copy(node.email, 'Пошту')}
            />
          </div>
        </div>
      ) : null}

      {lines.length ? (
        <div className="co-section">
          <div className="co-section-title">З яких питань звертатись</div>
          <ul className="co-duties">
            {lines.map((line, i) => (
              <li key={i} className={line.heading ? 'is-heading' : ''}>{line.text}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {managers.length > 0 ? (
        <div className="co-section">
          <div className="co-section-title">{managers.length > 1 ? 'Керівники' : 'Керівник'}</div>
          <div className="co-people">
            {managers.map((m) => <PersonLink key={m.id} doc={doc} node={m} onOpen={onOpen} />)}
          </div>
        </div>
      ) : null}

      {kids.length ? (
        <div className="co-section">
          <div className="co-section-title">{node.type === 'unit' ? 'Склад' : 'Підлеглі'} · {kids.length}</div>
          <div className="co-people">
            {kids.map((kid) => <PersonLink key={kid.id} doc={doc} node={kid} onOpen={onOpen} />)}
          </div>
        </div>
      ) : null}

      {editMode ? (
        <div className="co-section co-edit-bar">
          <button type="button" className="co-btn is-primary" onClick={() => onEdit(node.id)}>
            <Icon name="edit" size={16} /> Редагувати
          </button>
          <button type="button" className="co-btn" onClick={() => onAdd(node.id)}>
            <Icon name="plus" size={16} /> Підлеглий
          </button>
          <button type="button" className="co-btn" onClick={() => onAddBlank(node.id)}>
            <Icon name="user" size={16} /> Порожня картка
          </button>
          <button type="button" className="co-btn" onClick={() => onAdd(node.id, 'group')}>
            <Icon name="users" size={16} /> Загальна картка
          </button>
          {!node.parentId ? (
            <button type="button" className="co-btn" onClick={() => onAddAbove(node.id)}>
              <Icon name="levelUp" size={16} /> Рівень вище
            </button>
          ) : null}
          {node.parentId ? (
            <>
              <IconButton icon="up" label="Вище серед колег" disabled={pos <= 0} onClick={() => onMove(node.id, -1)} />
              <IconButton icon="down" label="Нижче серед колег" disabled={pos >= total - 1} onClick={() => onMove(node.id, 1)} />
            </>
          ) : null}
          <IconButton icon="trash" label="Видалити" className="is-danger" onClick={() => onDelete(node.id)} />
        </div>
      ) : null}
    </div>
  );
}

function PersonLink({ doc, node, onOpen }) {
  const color = resolveColor(doc, node.id);
  return (
    <button type="button" className="co-person-link" onClick={() => onOpen(node.id)} style={tone(color)}>
      <Avatar node={node} color={color} size={34} />
      <span className="co-card-text">
        <span className="co-card-name">{displayName(node)}</span>
        <span className="co-card-title">{node.type === 'unit' ? 'Підрозділ' : roleLine(node)}</span>
      </span>
      <Icon name="chevron" size={16} className="co-muted" />
    </button>
  );
}

// ─── Edit form ──────────────────────────────────────────────

function parentOptions(doc, excludeId) {
  const index = buildIndex(doc);
  const exclude = excludeId ? getDescendantIds(doc, excludeId) : new Set();
  if (excludeId) exclude.add(excludeId);
  const result = [];
  const walk = (node, depth) => {
    if (exclude.has(node.id)) return;
    result.push({
      id: node.id,
      label: `${'— '.repeat(depth)}${node.type === 'unit' ? `▣ ${node.title}` : `${displayName(node)}${node.name && node.title ? ` · ${node.title}` : ''}`}`,
    });
    for (const kid of index.children.get(node.id) || []) walk(kid, depth + 1);
  };
  if (index.root) walk(index.root, 0);
  return result;
}

// Center-crops an image file to a small square JPEG data URL for the avatar.
async function fileToAvatar(file, size = 160) {
  if (!file?.type?.startsWith('image/')) throw new Error('Оберіть файл зображення.');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Не вдалося прочитати зображення.'));
      image.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, size, size);
    context.imageSmoothingQuality = 'high';
    context.drawImage(
      img,
      (img.naturalWidth - side) / 2,
      (img.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      size,
      size
    );
    for (const quality of [0.85, 0.75, 0.6]) {
      const data = canvas.toDataURL('image/jpeg', quality);
      if (data.length <= PHOTO_MAX_LENGTH) return data;
    }
    throw new Error('Фото завелике.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function PhotoField({ form, setForm, color }) {
  const inputRef = useRef(null);
  const [error, setError] = useState('');
  const pick = async (file) => {
    setError('');
    try {
      const photo = await fileToAvatar(file);
      setForm((f) => ({ ...f, photo }));
    } catch (err) {
      setError(err.message || 'Не вдалося завантажити фото.');
    }
  };
  return (
    <div className="co-photo-field">
      <button type="button" className="co-photo-pick" onClick={() => inputRef.current?.click()} aria-label="Обрати фото">
        <Avatar node={form} color={color} size={72} />
        <span className="co-photo-badge"><Icon name="camera" size={14} /></span>
      </button>
      <div className="co-photo-actions">
        <button type="button" className="co-btn" onClick={() => inputRef.current?.click()}>
          <Icon name="upload" size={16} /> {form.photo ? 'Змінити фото' : 'Додати фото'}
        </button>
        {form.photo ? (
          <button type="button" className="co-link-btn is-danger" onClick={() => setForm((f) => ({ ...f, photo: '' }))}>
            Прибрати фото
          </button>
        ) : <span className="co-hint">Квадратна обрізка по центру, до 160×160</span>}
        {error ? <span className="co-hint is-error">{error}</span> : null}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) pick(file);
        }}
      />
    </div>
  );
}

function NodeForm({ doc, draft, isNew, above, onCancel, onSave }) {
  const [form, setForm] = useState(draft);
  const photoColor = resolveColor(doc, draft.parentId || draft.id);
  const set = (field) => (event) => setForm((f) => ({ ...f, [field]: event.target.value }));
  const options = useMemo(() => parentOptions(doc, isNew ? null : draft.id), [doc, draft.id, isNew]);
  const isRoot = above || (!isNew && !draft.parentId);
  // A person card may be saved empty: a placeholder to fill in later.
  const birthdayOk = form.type === 'unit' || !String(form.birthday || '').trim() || Boolean(normalizeBirthday(form.birthday));
  const hiredOk = form.type === 'unit' || !String(form.hired || '').trim() || Boolean(normalizeHired(form.hired));
  const valid = form.type === 'unit' ? Boolean(form.title.trim()) : birthdayOk && hiredOk;
  const parentIsUnit = doc.nodes.find((n) => n.id === form.parentId)?.type === 'unit';

  const submit = (event) => {
    event.preventDefault();
    if (!valid) return;
    onSave({
      ...form,
      head: form.type === 'person' && parentIsUnit && form.head === true,
      title: form.title.trim(),
      name: form.name.trim(),
      brands: form.brands.trim(),
      telegram: form.telegram.trim(),
      phone: form.phone.trim(),
      email: form.email.trim(),
      birthday: form.type === 'person' ? normalizeBirthday(form.birthday) : '',
      count: form.type === 'person' ? normalizeCount(form.count) : 0,
      hired: form.type === 'person' ? normalizeHired(form.hired) : '',
      large: form.type === 'person' && form.large === true,
      duties: form.duties.trim(),
    });
  };

  return (
    <form className="co-form" onSubmit={submit} id="co-node-form">
      <div className="co-segment" role="radiogroup" aria-label="Тип">
        {[['person', 'Співробітник', 'briefcase'], ['unit', 'Підрозділ / група', 'users']].map(([value, label, icon]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={form.type === value}
            className={form.type === value ? 'is-active' : ''}
            onClick={() => setForm((f) => ({ ...f, type: value }))}
          >
            <Icon name={icon} size={16} /> {label}
          </button>
        ))}
      </div>

      {!isRoot ? (
        <label className="co-field">
          <span>Підпорядковується</span>
          <select value={form.parentId || ''} onChange={set('parentId')}>
            {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </label>
      ) : null}

      {form.type === 'unit' ? (
        <>
          <label className="co-field">
            <span>Назва підрозділу *</span>
            <input value={form.title} onChange={set('title')} placeholder="Напр. Digital Unit" autoFocus />
          </label>
          <div className="co-field">
            <span>Колір</span>
            <div className="co-swatches">
              {UNIT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`co-swatch ${form.color === c ? 'is-active' : ''}`}
                  style={{ background: c }}
                  onClick={() => setForm((f) => ({ ...f, color: c }))}
                  aria-label={`Колір ${c}`}
                />
              ))}
            </div>
          </div>
          <label className="co-field">
            <span>Опис / з яких питань звертатись</span>
            <textarea rows={4} value={form.duties} onChange={set('duties')} placeholder="Кожен пункт з нового рядка" />
          </label>
        </>
      ) : (
        <>
          <PhotoField form={form} setForm={setForm} color={photoColor} />
          {parentIsUnit && !above ? (
            <label className="co-check">
              <input
                type="checkbox"
                checked={form.head === true}
                onChange={(event) => setForm((f) => ({ ...f, head: event.target.checked }))}
              />
              <span>
                <strong>Керівництво підрозділу</strong>
                <small>Картка стоїть у блоці підрозділу, решта підпорядковується їй (керівник, співвласник)</small>
              </span>
            </label>
          ) : null}
          <p className="co-hint">Усі поля необов'язкові: можна зберегти порожню картку й заповнити пізніше.</p>
          <div className="co-grid-2">
            <label className="co-field">
              <span>ПІБ</span>
              <input value={form.name} onChange={set('name')} placeholder="Прізвище Ім'я" autoFocus />
            </label>
            <label className="co-field">
              <span>Посада</span>
              <input value={form.title} onChange={set('title')} placeholder="Напр. Brand Manager" />
            </label>
          </div>
          <label className="co-field co-field-short">
            <span>Дата прийому на роботу</span>
            <input
              value={form.hired || ''}
              onChange={set('hired')}
              placeholder="ДД.ММ.РРРР, напр. 28.08.2024"
              inputMode="decimal"
              maxLength={10}
              autoComplete="off"
              aria-invalid={!hiredOk}
            />
            {hiredOk ? (
              <span className="co-hint">Щороку в цей день картка отримає стрічку «N років з нами» і зірочки.</span>
            ) : (
              <span className="co-hint is-error">Введіть дату повністю, наприклад 28.08.2024</span>
            )}
          </label>
          <label className="co-check">
            <input
              type="checkbox"
              checked={form.large === true}
              onChange={(event) => setForm((f) => ({ ...f, large: event.target.checked }))}
            />
            <span>
              <strong>Велика картка</strong>
              <small>Картка на схемі більша за інші — для власників і ключових керівників</small>
            </span>
          </label>
          <label className="co-field co-field-short">
            <span>Кількість людей</span>
            <input
              type="number"
              min="0"
              max="999"
              step="1"
              value={form.count || ''}
              onChange={set('count')}
              placeholder="1"
              inputMode="numeric"
            />
            <span className="co-hint">Для загальної картки, коли людей багато: вкажіть посаду й кількість, напр. «Комірник» і 19. ПІБ тоді не потрібен.</span>
          </label>
          <label className="co-field">
            <span>Бренди</span>
            <input value={form.brands} onChange={set('brands')} placeholder="Shelly, Barbers, Joly Lab" />
          </label>
          <div className="co-grid-3">
            <label className="co-field">
              <span>Telegram</span>
              <input value={form.telegram} onChange={set('telegram')} placeholder="@username" autoCapitalize="none" />
            </label>
            <label className="co-field">
              <span>Телефон</span>
              <input value={form.phone} onChange={set('phone')} placeholder="+380…" inputMode="tel" />
            </label>
            <label className="co-field">
              <span>Пошта</span>
              <input value={form.email} onChange={set('email')} placeholder="name@company.com" inputMode="email" autoCapitalize="none" />
            </label>
          </div>
          <label className="co-field co-field-short">
            <span>День народження</span>
            <input
              value={form.birthday || ''}
              onChange={set('birthday')}
              placeholder="ДД.ММ, напр. 11.11"
              inputMode="decimal"
              maxLength={6}
              autoComplete="off"
              aria-invalid={!birthdayOk}
            />
            {birthdayOk ? (
              <span className="co-hint">Лише день і місяць. У цей день картку прикрасять кульки, хлопавки й серпантин.</span>
            ) : (
              <span className="co-hint is-error">Введіть день і місяць, наприклад 11.11</span>
            )}
          </label>
          <label className="co-field">
            <span>З яких питань звертатись</span>
            <textarea rows={6} value={form.duties} onChange={set('duties')} placeholder="Кожен пункт з нового рядка" />
          </label>
        </>
      )}
      <div className="co-form-foot">
        <button type="button" className="co-btn" onClick={onCancel}>Скасувати</button>
        <button type="submit" className="co-btn is-primary" disabled={!valid}>
          <Icon name="check" size={16} /> {isNew ? 'Додати' : 'Зберегти'}
        </button>
      </div>
    </form>
  );
}

// ─── Settings ───────────────────────────────────────────────

const SAVE_LABELS = {
  idle: 'Початкова версія — ще не змінювалась',
  saving: 'Збереження…',
  remote: 'Збережено для всіх',
  local: 'Збережено лише на цьому пристрої',
  loading: 'Завантаження…',
};

function SettingsPanel({ doc, editMode, setEditMode, saveState, onMeta, onImportExcel, onImportJson, onExport, onReset, onAddTop, onAddBlank, onAddAbove }) {
  const excelRef = useRef(null);
  const jsonRef = useRef(null);
  return (
    <div className="co-settings">
      <label className="co-switch-row">
        <span>
          <strong>Режим редагування</strong>
          <small>Додавайте, змінюйте, переміщуйте та видаляйте картки</small>
        </span>
        <input type="checkbox" className="co-switch" checked={editMode} onChange={(e) => setEditMode(e.target.checked)} />
      </label>

      <div className="co-section-title">Заголовок сторінки</div>
      <label className="co-field">
        <span>Назва</span>
        <input value={doc.title} onChange={(e) => onMeta({ title: e.target.value })} />
      </label>
      <label className="co-field">
        <span>Підзаголовок</span>
        <input value={doc.subtitle} onChange={(e) => onMeta({ subtitle: e.target.value })} placeholder="Напр. назва компанії" />
      </label>

      <div className="co-section-title">Швидкі дії</div>
      <div className="co-actions-grid">
        <button type="button" className="co-tile" onClick={() => onAddTop('unit')}>
          <Icon name="users" /> Новий підрозділ
        </button>
        <button type="button" className="co-tile" onClick={() => onAddTop('person')}>
          <Icon name="briefcase" /> Новий співробітник
        </button>
        <button type="button" className="co-tile" onClick={onAddBlank}>
          <Icon name="user" /> Порожня картка
        </button>
        <button type="button" className="co-tile" onClick={() => onAddTop('group')}>
          <Icon name="users" /> Загальна картка
        </button>
        <button type="button" className="co-tile" onClick={onAddAbove}>
          <Icon name="levelUp" /> Рівень над керівником
        </button>
        <button type="button" className="co-tile" onClick={() => excelRef.current?.click()}>
          <Icon name="file" /> Імпорт з Excel
        </button>
        <button type="button" className="co-tile" onClick={onExport}>
          <Icon name="download" /> Експорт JSON
        </button>
        <button type="button" className="co-tile" onClick={() => jsonRef.current?.click()}>
          <Icon name="upload" /> Імпорт JSON
        </button>
        <button type="button" className="co-tile is-danger" onClick={onReset}>
          <Icon name="reset" /> Скинути до початкової
        </button>
      </div>
      <input
        ref={excelRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onImportExcel(file);
        }}
      />
      <input
        ref={jsonRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onImportJson(file);
        }}
      />
      <p className="co-hint">
        Excel має бути у форматі таблиці «Контакти»: блоки підрозділів у колонці A, далі №, ПІБ, Посада, Бренд,
        Телеграм, Телефон, Пошта та «з яких питань звертатись».
      </p>

      <div className={`co-sync is-${saveState}`}>
        <Icon name="cloud" size={16} />
        <span>
          {SAVE_LABELS[saveState]}
          {!isRemoteEnabled ? ' · спільне сховище не налаштоване' : ''}
        </span>
      </div>
    </div>
  );
}

// ─── App ────────────────────────────────────────────────────

export default function CompanyApp() {
  useTheme();
  const admin = useAdminSession();
  const fromShop = useMemo(() => openedPeopleFromShop(window.location.href, document.referrer), []);
  const adminAccess = admin.ready ? canEditPeople(admin.session, fromShop) : null;
  const canEdit = adminAccess === true && !PREVIEW_TOP;
  const canManageSettings = canEdit && admin.session?.isSuper === true;
  useEffect(() => {
    if (!fromShop) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('from') === 'shop') return;
    url.searchParams.set('from', 'shop');
    window.history.replaceState(window.history.state, '', url);
  }, [fromShop]);
  const cached = useMemo(() => readCache(), []);
  const [doc, setDoc] = useState(() => prepareDoc(cached?.doc || seedDoc()));
  const [history, setHistory] = useState([]);
  const [view, setView] = useState(() => readPref(VIEW_KEY, window.innerWidth < 760 ? 'list' : 'tree'));
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState(null);
  const [focusId, setFocusId] = useState(null);
  const [form, setForm] = useState(null); // { draft, isNew }
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsVisible = canManageSettings && settingsOpen;
  const [editing, setEditMode] = useState(false);
  const editMode = canEdit && editing;
  const [deleteId, setDeleteId] = useState(null);
  const [confirm, setConfirm] = useState(null); // { title, text, action, danger }
  // On phones start with units folded so the whole department fits on screen.
  const [collapsed, setCollapsed] = useState(() => (window.innerWidth < 760
    ? new Set((cached?.doc || seedDoc()).nodes.filter((n) => n.type === 'unit' && n.parentId).map((n) => n.id))
    : new Set()));
  const [saveState, setSaveState] = useState(isRemoteEnabled ? 'loading' : 'idle');
  const [toast, setToast] = useState('');
  const searchRef = useRef(null);
  // Birthday decorations follow the calendar day, also across midnight.
  const [dayKey, setDayKey] = useState(() => new Date().toDateString());
  useEffect(() => {
    const timer = setInterval(() => setDayKey(new Date().toDateString()), 60000);
    return () => clearInterval(timer);
  }, []);
  const today = useMemo(() => PREVIEW_DATE || new Date(dayKey), [dayKey]);
  const [holidaysOpen, setHolidaysOpen] = useState(true);
  const closeHolidays = useCallback(() => setHolidaysOpen(false), []);
  const saveTimer = useRef(null);
  const toastTimer = useRef(null);
  const dirty = useRef(false);
  const initiallyFoldedLeaders = useRef(new Set());

  const index = useMemo(() => buildIndex(doc), [doc]);
  const topLeadership = useMemo(() => {
    const topLevel = index.children.get(index.root?.id) || [];
    return TOP_LEADERSHIP_ORDER.map((name) => topLevel.find((node) => node.type === 'person' && node.name === name)).filter(Boolean);
  }, [index]);
  const holidays = useMemo(() => celebrationsToday(doc, today), [doc, today]);
  const stats = useMemo(() => ({
    people: totalPeople(doc),
    units: doc.nodes.filter((n) => n.type === 'unit').length,
  }), [doc]);

  const notify = useCallback((message) => {
    setToast(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2200);
  }, []);

  useEffect(() => {
    const folded = initiallyFoldedLeaders.current;
    const newLeaders = topLeadership.filter((node) => !folded.has(node.id) && index.children.get(node.id)?.length);
    if (!newLeaders.length) return;
    const ids = newLeaders.map((node) => node.id);
    ids.forEach((id) => folded.add(id));
    setCollapsed((current) => new Set([...current, ...ids]));
  }, [index, topLeadership]);

  useEffect(() => {
    if (canEdit) return;
    clearTimeout(saveTimer.current);
    setEditMode(false);
    setForm(null);
    setDeleteId(null);
    setConfirm(null);
  }, [canEdit]);

  useEffect(() => {
    if (!canManageSettings) setSettingsOpen(false);
  }, [canManageSettings]);

  // Only a verified admin can upload an unsynced draft from this device.
  useEffect(() => {
    if (!isRemoteEnabled || adminAccess === null) return;
    let cancelled = false;
    fetchRemote()
      .then((remote) => {
        if (cancelled) return;
        if (dirty.current) return; // user already editing; their save wins
        const localUnsynced = canEdit && cached && !cached.synced;
        if (remote && !(localUnsynced && cached.doc.updatedAt > remote.updatedAt)) {
          setDoc(prepareDoc(remote));
          // Keep any local admin draft intact while viewing as a guest.
          if (!PREVIEW_TOP && (canEdit || !cached || cached.synced)) writeCache(remote, true);
          setSaveState('remote');
        } else if (localUnsynced) {
          setSaveState('saving');
          saveDoc(cached.doc).then(setSaveState);
        } else {
          setSaveState('idle');
        }
      })
      .catch((error) => {
        console.warn('company_structure load failed:', error);
        if (!cancelled) setSaveState(cached && !cached.synced ? 'local' : 'idle');
      });
    return () => {
      cancelled = true;
    };
  }, [adminAccess, cached, canEdit]);

  const scheduleSave = useCallback((next) => {
    if (!canEdit) return;
    dirty.current = true;
    setSaveState('saving');
    writeCache(next, false);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveDoc(next).then((result) => setSaveState(result));
    }, 700);
  }, [canEdit]);

  const commit = useCallback((next, message) => {
    if (next === doc) return;
    setHistory((h) => [...h.slice(-HISTORY_LIMIT + 1), doc]);
    setDoc(next);
    scheduleSave(next);
    if (message) notify(message);
    haptic('light');
  }, [doc, notify, scheduleSave]);

  const undo = () => {
    if (!history.length) return;
    const previous = { ...history[history.length - 1], updatedAt: new Date().toISOString() };
    setHistory(history.slice(0, -1));
    setDoc(previous);
    scheduleSave(previous);
    notify('Дію скасовано');
  };

  // "/" jumps to search from anywhere outside a text field.
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target.closest?.('input, textarea, select, [contenteditable]')) return;
      if (document.querySelector('[data-co-modal]')) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Inside Telegram the native Back button closes the top-most layer.
  const layerOpen = Boolean(openId || form || settingsVisible || deleteId || confirm);
  const closeLayer = useRef(null);
  closeLayer.current = () => {
    if (confirm) setConfirm(null);
    else if (deleteId) setDeleteId(null);
    else if (form) setForm(null);
    else if (settingsVisible) setSettingsOpen(false);
    else setOpenId(null);
  };
  useEffect(() => {
    const back = telegramApp()?.BackButton;
    if (!back || !layerOpen) return undefined;
    const onBack = () => closeLayer.current();
    try {
      back.onClick(onBack);
      back.show();
    } catch {
      return undefined;
    }
    return () => {
      try {
        back.offClick(onBack);
        back.hide();
      } catch {
        // ignore
      }
    };
  }, [layerOpen]);

  // Close a sheet if its node disappeared (delete / undo / import).
  useEffect(() => {
    if (openId && !index.byId.has(openId)) setOpenId(null);
  }, [index, openId]);

  const changeView = (next) => {
    setView(next);
    writePref(VIEW_KEY, next);
  };

  const openNode = useCallback((id) => {
    setOpenId(id);
    setFocusId(id);
  }, []);

  const startAdd = useCallback((parentId, type) => {
    // 'group' opens the person form pre-set as a shared card for several people.
    const group = type === 'group';
    const defaultType = group ? 'person' : type || 'person';
    setForm({ isNew: true, draft: emptyNode({ type: defaultType, count: group ? 2 : 0, parentId: parentId || index.root?.id || null }) });
  }, [index]);

  const startEdit = useCallback((id) => {
    const node = index.byId.get(id);
    if (node) setForm({ isNew: false, draft: { ...node } });
  }, [index]);

  // One tap: an empty placeholder card under `parentId`.
  const addBlank = useCallback((parentId) => {
    const blank = emptyNode({ parentId: parentId || index.root?.id || null });
    commit(addNode(doc, blank), 'Порожню картку додано');
    setCollapsed((s) => { const c = new Set(s); c.delete(blank.parentId); return c; });
    setFocusId(blank.id);
  }, [commit, doc, index]);

  // A new card above the current head of the structure.
  const startAddAbove = useCallback(() => {
    if (!index.root) return;
    setForm({ isNew: true, above: index.root.id, draft: emptyNode({ type: 'unit' }) });
  }, [index]);

  const saveForm = (values) => {
    if (form.above) {
      commit(insertAbove(doc, form.above, values), 'Рівень додано');
      setFocusId(values.id);
    } else if (form.isNew) {
      const next = addNode(doc, values);
      commit(next, values.type === 'unit' ? 'Підрозділ додано' : 'Співробітника додано');
      const added = next.nodes.find((n) => n.id === values.id);
      if (added?.parentId) setCollapsed((s) => { const c = new Set(s); c.delete(added.parentId); return c; });
      setFocusId(values.id);
    } else {
      commit(updateNode(doc, values.id, values), 'Зміни збережено');
    }
    setForm(null);
  };

  const requestDelete = (id) => setDeleteId(id);
  const doDelete = (mode) => {
    const node = index.byId.get(deleteId);
    commit(removeNode(doc, deleteId, mode), `${node?.type === 'unit' ? 'Підрозділ' : 'Картку'} видалено`);
    setDeleteId(null);
    setOpenId(null);
  };

  const ctx = {
    doc,
    index,
    topLeadership,
    editMode,
    highlightId: focusId,
    today,
    onOpen: openNode,
    onAdd: (id, type) => startAdd(id, type),
    onEdit: startEdit,
    collapsed,
    toggle: (id) => setCollapsed((s) => {
      const c = new Set(s);
      if (c.has(id)) c.delete(id);
      else c.add(id);
      return c;
    }),
    expandAll: () => setCollapsed(new Set()),
    collapseAll: () => setCollapsed(new Set(doc.nodes.filter((n) => n.parentId && index.children.get(n.id)?.length).map((n) => n.id))),
  };

  const importExcel = async (file) => {
    try {
      const { fileToDoc } = await import('./importRows');
      const next = await fileToDoc(file, { title: doc.title, subtitle: doc.subtitle });
      setConfirm({
        title: 'Замінити структуру?',
        text: `У файлі знайдено ${next.nodes.filter((n) => n.type === 'person').length} співробітників і ${next.nodes.filter((n) => n.type === 'unit').length} підрозділів. Поточну структуру буде замінено (можна скасувати).`,
        action: () => commit(next, 'Структуру імпортовано з Excel'),
      });
    } catch (error) {
      notify(error.message || 'Не вдалося прочитати файл');
    }
  };

  const importJson = async (file) => {
    try {
      const parsed = JSON.parse(await file.text());
      const next = normalizeDoc(parsed);
      if (!next.nodes.length) throw new Error('У файлі немає карток.');
      setConfirm({
        title: 'Замінити структуру?',
        text: `Буде завантажено ${next.nodes.length} карток з файлу. Поточну структуру буде замінено (можна скасувати).`,
        action: () => commit({ ...next, updatedAt: new Date().toISOString() }, 'Структуру імпортовано'),
      });
    } catch (error) {
      notify(error.message || 'Невірний JSON');
    }
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `company-structure-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  const reset = () => setConfirm({
    title: 'Скинути структуру?',
    text: 'Структура повернеться до початкової версії з Excel-файлу відділу. Цю дію можна скасувати кнопкою «Скасувати дію».',
    danger: true,
    action: () => commit({ ...seedDoc(), updatedAt: new Date().toISOString() }, 'Структуру скинуто'),
  });

  const deleting = deleteId ? index.byId.get(deleteId) : null;
  const deletingKids = deleting ? (index.children.get(deleting.id) || []).length : 0;
  const deletingAll = deleting ? getDescendantIds(doc, deleting.id).size : 0;

  return (
    <div className={`co-app ${editMode ? 'is-editing' : ''}`}>
      <header className="co-header">
        <div className="co-header-top">
          <div className="co-brand">
            <span className="co-brand-mark"><Icon name="building" size={20} /></span>
            <div>
              <h1>{doc.title}</h1>
              <p>
                {doc.subtitle ? `${doc.subtitle} · ` : ''}
                {stats.people} {pluralPeople(stats.people)} · {stats.units} підрозділів
              </p>
            </div>
          </div>
          <div className="co-header-actions">
            {editMode && history.length ? (
              <IconButton icon="undo" label="Скасувати дію" onClick={undo} />
            ) : null}
            {canManageSettings ? (
              <IconButton
                icon="settings"
                label="Налаштування"
                active={settingsVisible || editMode}
                onClick={() => setSettingsOpen(true)}
              />
            ) : null}
            {canEdit && !canManageSettings && !editMode ? (
              <IconButton icon="edit" label="Редагувати структуру" onClick={() => setEditMode(true)} />
            ) : null}
          </div>
        </div>
        <div className="co-toolbar">
          <label className="co-search">
            <Icon name="search" size={17} />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Escape') return;
                if (query) setQuery('');
                else e.currentTarget.blur();
              }}
              placeholder="Пошук: ім'я, посада, бренд…"
              aria-label="Пошук"
              enterKeyHint="search"
              autoComplete="off"
            />
            {query ? (
              <button type="button" onClick={() => { setQuery(''); searchRef.current?.focus(); }} aria-label="Очистити пошук">
                <Icon name="close" size={15} />
              </button>
            ) : <kbd className="co-kbd" aria-hidden="true">/</kbd>}
          </label>
          <div className="co-view-toggle" data-view={view} role="group" aria-label="Вигляд оргструктури">
            <button type="button" aria-pressed={view === 'tree'} onClick={() => changeView('tree')}>
              <Icon name="tree" size={16} /> <span>Схема</span>
            </button>
            <button type="button" aria-pressed={view === 'list'} onClick={() => changeView('list')}>
              <Icon name="list" size={16} /> <span>Список</span>
            </button>
          </div>
        </div>
        {editMode ? (
          <div className="co-edit-banner">
            <span><Icon name="edit" size={15} /> Режим редагування</span>
            <span className="co-edit-status">{SAVE_LABELS[saveState]}</span>
            <button type="button" onClick={() => setEditMode(false)}>Готово</button>
          </div>
        ) : null}
        {PREVIEW_TOP ? (
          <div className="co-edit-banner">
            <span><Icon name="users" size={15} /> Попередній перегляд</span>
            <span className="co-edit-status">Нову структуру ще не збережено</span>
          </div>
        ) : null}
        {saveState === 'loading' ? <div className="co-progress" role="progressbar" aria-label="Завантаження структури" /> : null}
      </header>

      <main className="co-main">
        {query.trim() ? (
          <SearchResults doc={doc} query={query} onOpen={openNode} onClear={() => setQuery('')} />
        ) : !index.root ? (
          <div className="co-empty">
            <p>Структура порожня.</p>
            {canEdit ? (
              <button type="button" className="co-btn is-primary" onClick={() => setForm({ isNew: true, draft: emptyNode({ type: 'person' }) })}>
                <Icon name="plus" size={16} /> Додати керівника
              </button>
            ) : null}
          </div>
        ) : view === 'tree' ? (
          <TreeView ctx={ctx} focusId={focusId} />
        ) : (
          <ListView ctx={ctx} />
        )}
      </main>

      <Sheet open={Boolean(openId)} onClose={() => setOpenId(null)} title={index.byId.get(openId)?.type === 'unit' ? 'Підрозділ' : 'Співробітник'}>
        {openId ? (
          <NodeDetails
            doc={doc}
            nodeId={openId}
            onOpen={openNode}
            onEdit={startEdit}
            onAdd={(id, type) => startAdd(id, type)}
            today={today}
            onAddBlank={addBlank}
            onAddAbove={startAddAbove}
            onDelete={requestDelete}
            onMove={(id, dir) => commit(moveSibling(doc, id, dir))}
            editMode={editMode}
            notify={notify}
          />
        ) : null}
      </Sheet>

      <Sheet
        open={canEdit && Boolean(form)}
        onClose={() => setForm(null)}
        title={form?.above ? 'Новий рівень над керівником' : form?.isNew ? 'Нова картка' : 'Редагування'}
        wide
      >
        {form ? (
          <NodeForm
            key={form.draft.id}
            doc={doc}
            draft={form.draft}
            isNew={form.isNew}
            above={Boolean(form.above)}
            onCancel={() => setForm(null)}
            onSave={saveForm}
          />
        ) : null}
      </Sheet>

      <Sheet open={settingsVisible} onClose={() => setSettingsOpen(false)} title="Налаштування">
        <SettingsPanel
          doc={doc}
          editMode={editMode}
          setEditMode={(value) => {
            setEditMode(value);
            if (value) setSettingsOpen(false);
          }}
          saveState={saveState}
          onMeta={(patch) => {
            const next = { ...doc, ...patch, updatedAt: new Date().toISOString() };
            setDoc(next);
            scheduleSave(next);
          }}
          onImportExcel={importExcel}
          onImportJson={importJson}
          onExport={exportJson}
          onReset={reset}
          onAddTop={(type) => {
            setSettingsOpen(false);
            setEditMode(true);
            startAdd(index.root?.id, type);
          }}
          onAddBlank={() => {
            setSettingsOpen(false);
            setEditMode(true);
            addBlank(index.root?.id);
          }}
          onAddAbove={() => {
            setSettingsOpen(false);
            setEditMode(true);
            startAddAbove();
          }}
        />
      </Sheet>

      {canEdit && deleting ? (
        <Dialog
          onClose={() => setDeleteId(null)}
          title={`Видалити «${deleting.type === 'unit' ? deleting.title : deleting.name || deleting.title}»?`}
        >
          {deletingKids ? (
            <>
              <p>У картці є підлеглі ({deletingAll}). Що з ними зробити?</p>
              <div className="co-dialog-actions is-column">
                {deleting.parentId || deletingKids === 1 ? (
                  <button type="button" className="co-btn is-primary" onClick={() => doDelete('reassign')}>
                    Перевести підлеглих на рівень вище
                  </button>
                ) : null}
                <button type="button" className="co-btn is-danger" onClick={() => doDelete('cascade')}>
                  Видалити разом з усіма підлеглими
                </button>
                <button type="button" className="co-btn" onClick={() => setDeleteId(null)}>Скасувати</button>
              </div>
            </>
          ) : (
            <div className="co-dialog-actions">
              <button type="button" className="co-btn" onClick={() => setDeleteId(null)}>Скасувати</button>
              <button type="button" className="co-btn is-danger" onClick={() => doDelete('reassign')}>Видалити</button>
            </div>
          )}
        </Dialog>
      ) : null}

      {canEdit && confirm ? (
        <Dialog onClose={() => setConfirm(null)} title={confirm.title}>
          <p>{confirm.text}</p>
          <div className="co-dialog-actions">
            <button type="button" className="co-btn" onClick={() => setConfirm(null)}>Скасувати</button>
            <button
              type="button"
              className={`co-btn ${confirm.danger ? 'is-danger' : 'is-primary'}`}
              onClick={() => {
                confirm.action();
                setConfirm(null);
                setSettingsOpen(false);
              }}
            >
              Підтвердити
            </button>
          </div>
        </Dialog>
      ) : null}

      {holidaysOpen && saveState !== 'loading' && holidays.length ? (
        <Holidays items={holidays} doc={doc} onOpen={openNode} onClose={closeHolidays} />
      ) : null}

      <div className={`co-toast ${toast ? 'is-visible' : ''}`} role="status" aria-live="polite">{toast}</div>
    </div>
  );
}
