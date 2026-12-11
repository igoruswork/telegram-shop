import { isHexColor, hexToRgb, darkenHex } from './lib/display';
import { sortProducts, applyProductChanges, createProductEventBuffer, createCatalogCacheWriter } from './lib/catalogUpdates';
import { useShopNavigation } from './lib/useShopNavigation';
import React, { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from 'react';
import { useTelegram } from './lib/useTelegram';
import {
  fetchAppSettings,
  fetchCatalogUserAccess,
  fetchProducts,
  logAccess,
  saveAppSettings,
  subscribeToAppSettings,
  subscribeToProducts,
  supabaseConfigError,
  updateAccessLogSession,
} from './lib/supabase';
import { GatePage } from './pages/GatePage';
import { CatalogPage } from './pages/CatalogPage';
import { isPhoneComplete, normalizePhoneInput } from './lib/phone';
import { loadStoredUser, USER_STORAGE_KEY } from './lib/shopSession';
import { remainingCart, saveCart } from './lib/checkout';
import { adminHasAccess, useAdminSession } from './lib/adminAccess';
import { canOpenShopAdminSection, isShopAdminForAccount } from './lib/adminPermissions';
import { AdminPasswordForm } from './components/AdminPasswordForm';
import { ShopSnowfall } from './components/ShopSnowfall';
import { isComingSoon } from './lib/productDisplay';
import { getProductDiscountedPrice, normalizeBrandDiscounts } from './lib/brandDiscounts';
import { normalizeOrderIssueTemplate, validateOrderIssueTemplate } from './lib/orderIssueTemplate';
import './styles.css';

const ProductPage = React.lazy(() => import('./pages/ProductPage').then((module) => ({ default: module.ProductPage })));
const AdminPage = React.lazy(() => import('./pages/AdminPage').then((module) => ({ default: module.AdminPage })));
const CartDrawer = React.lazy(() => import('./components/CartDrawer').then((module) => ({ default: module.CartDrawer })));

const ADMIN_PHONE = '+380111111111';
const DEFAULT_ADMIN_PHONES = [ADMIN_PHONE];
const DEFAULT_BRAND_COLOR = '#075985';
const DEFAULT_PAYMENT_CARD_COLOR = '#B8A477';
const DEFAULT_PAYMENT_TAX_ID = '3830010811';
const DEFAULT_PAYMENT_CARD_VISIBILITY = {
  enabled: true,
  name: true,
  iban: true,
  taxId: true,
  extraDetails: true,
};
const DEFAULT_ADMIN_SECTION_ORDER = [
  'title', 'create', 'colors', 'brands', 'details', 'pricing', 'visibility',
  'access', 'access-log', 'admins', 'orders', 'section-order',
];
const BRAND_COLORS_STORAGE_KEY = 'telegram-shop-brand-colors';
const CATALOG_CACHE_STORAGE_KEY = 'telegram-shop-catalog-cache:v2';
const CATALOG_CACHE_TTL_MS = 10 * 60 * 1000;
const CART_STORAGE_PREFIX = 'telegram-shop-cart:';

function loadStoredBrandColors() {
  try {
    const raw = localStorage.getItem(BRAND_COLORS_STORAGE_KEY);
    if (!raw) return {};

    const parsed = JSON.parse(raw);
    return normalizeBrandColors(parsed);
  } catch {
    return {};
  }
}

function normalizeAdminPhones(value) {
  const source = Array.isArray(value) ? value : [];
  const phones = source
    .map((phone) => normalizePhoneInput(phone))
    .filter(isPhoneComplete);

  const uniquePhones = [...new Set(phones)];
  return uniquePhones.length ? uniquePhones : DEFAULT_ADMIN_PHONES;
}

function cartStorageKey(phone) {
  const normalizedPhone = normalizePhoneInput(phone);
  return isPhoneComplete(normalizedPhone) ? `${CART_STORAGE_PREFIX}${normalizedPhone}` : '';
}

function loadStoredCart(storageKey) {
  if (!storageKey) return [];

  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey) || '[]');
    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter((item) => item && item.id && item.name && Number(item.price) >= 0 && Number(item.qty) > 0)
      .map((item) => ({
        id: item.id,
        name: String(item.name),
        price: Number(item.price),
        sku: String(item.sku || ''),
        thumbnail_url: String(item.thumbnail_url || ''),
        qty: Math.max(1, Math.floor(Number(item.qty))),
      }));
  } catch {
    return [];
  }
}

function loadStoredCatalogCache() {
  try {
    const cached = JSON.parse(localStorage.getItem(CATALOG_CACHE_STORAGE_KEY) || 'null');
    const cachedAt = Number(cached?.cachedAt || 0);
    const products = Array.isArray(cached?.products) ? cached.products : [];

    if (!cachedAt || Date.now() - cachedAt > CATALOG_CACHE_TTL_MS || products.length === 0) {
      return null;
    }

    return sortProducts(products.filter((product) => product && product.id && product.name));
  } catch {
    return null;
  }
}

function saveCatalogCache(products) {
  try {
    localStorage.setItem(CATALOG_CACHE_STORAGE_KEY, JSON.stringify({
      cachedAt: Date.now(),
      products,
    }));
  } catch {
    // The catalog stays functional if browser storage is unavailable or full.
  }
}

function normalizeBrandColors(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};

  return Object.fromEntries(
    Object.entries(value).filter(([brand, color]) => String(brand).trim() && isHexColor(color))
  );
}

function normalizePaymentCardVisibility(value) {
  const source = value && typeof value === 'object' ? value : {};

  return Object.fromEntries(
    Object.entries(DEFAULT_PAYMENT_CARD_VISIBILITY).map(([key, defaultValue]) => [
      key,
      typeof source[key] === 'boolean' ? source[key] : defaultValue,
    ])
  );
}

function normalizeAdminSectionOrder(value) {
  const requestedIds = Array.isArray(value) ? value : [];
  const knownIds = new Set(DEFAULT_ADMIN_SECTION_ORDER);
  const uniqueIds = [...new Set(requestedIds.filter((id) => knownIds.has(id)))];

  return [...uniqueIds, ...DEFAULT_ADMIN_SECTION_ORDER.filter((id) => !uniqueIds.includes(id))];
}

function normalizeAppSettings(value) {
  const brandColors = normalizeBrandColors(value?.brandColors || value?.brand_colors || {});
  const brandDiscounts = normalizeBrandDiscounts(value?.brandDiscounts || value?.brand_discounts || {});
  const adminPhones = normalizeAdminPhones(value?.adminPhones || value?.admin_phones || []);
  const paymentDetails = String(value?.paymentDetails || value?.payment_details || '')
    .trim()
    .slice(0, 180);
  const paymentIban = String(value?.paymentIban || value?.payment_iban || '')
    .toLocaleUpperCase('uk-UA')
    .replace(/\s+/g, '')
    .slice(0, 34);
  const paymentCardColor = isHexColor(value?.paymentCardColor || value?.payment_card_color)
    ? (value.paymentCardColor || value.payment_card_color).toUpperCase()
    : DEFAULT_PAYMENT_CARD_COLOR;
  const paymentTaxId = String(value?.paymentTaxId || value?.payment_tax_id || DEFAULT_PAYMENT_TAX_ID)
    .replace(/\s+/g, '')
    .slice(0, 16);
  const paymentExtraDetails = String(value?.paymentExtraDetails || value?.payment_extra_details || '')
    .trim()
    .slice(0, 280);
  const paymentCardVisibility = normalizePaymentCardVisibility(
    value?.paymentCardVisibility || value?.payment_card_visibility
  );
  const adminSectionOrder = normalizeAdminSectionOrder(
    value?.adminSectionOrder || value?.admin_section_order
  );

  return {
    brandColors,
    brandDiscounts,
    adminPhones,
    paymentDetails,
    paymentIban,
    paymentCardColor,
    paymentTaxId,
    paymentExtraDetails,
    paymentCardVisibility,
    adminSectionOrder,
    orderIssueTemplate: normalizeOrderIssueTemplate(value?.orderIssueTemplate),
  };
}

export default function App() {
  const { tg, user, haptic, hapticNotification } = useTelegram();
  const storedUser = useMemo(loadStoredUser, []);
  const [initialCatalogCache] = useState(loadStoredCatalogCache);
  const [brandColors, setBrandColors] = useState(loadStoredBrandColors);
  const [brandDiscounts, setBrandDiscounts] = useState({});
  const [adminPhones, setAdminPhones] = useState(DEFAULT_ADMIN_PHONES);
  const [paymentDetails, setPaymentDetails] = useState('');
  const [paymentIban, setPaymentIban] = useState('');
  const [paymentCardColor, setPaymentCardColor] = useState(DEFAULT_PAYMENT_CARD_COLOR);
  const [paymentTaxId, setPaymentTaxId] = useState(DEFAULT_PAYMENT_TAX_ID);
  const [paymentExtraDetails, setPaymentExtraDetails] = useState('');
  const [paymentCardVisibility, setPaymentCardVisibility] = useState(DEFAULT_PAYMENT_CARD_VISIBILITY);
  const [adminSectionOrder, setAdminSectionOrder] = useState(DEFAULT_ADMIN_SECTION_ORDER);
  const [orderIssueTemplate, setOrderIssueTemplate] = useState(() => normalizeOrderIssueTemplate());
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [remoteSettingsFound, setRemoteSettingsFound] = useState(false);
  const defaultBrandColor = brandColors.__default || DEFAULT_BRAND_COLOR;
  const saveSettingsTimeoutRef = useRef(null);
  const settingsSaveChainRef = useRef(Promise.resolve());
  const localSettingsMigrationRef = useRef(false);
  const storedAccessLoggedRef = useRef(false);
  const settingsSnapshotRef = useRef({});
  // Preserve retired/unknown server fields when saving unrelated settings.
  const remoteSettingsRef = useRef({});

  // ─── Авторизація (гейт) ──────────────────────────────
  const [authorized, setAuthorized] = useState(false);
  const [accessChecked, setAccessChecked] = useState(!storedUser);
  const [gateData, setGateData] = useState(storedUser || { phone: '', lastName: '' });
  const [accessSession, setAccessSession] = useState(null);
  // The verified admin session must belong to the current catalog account.
  const adminSession = useAdminSession();
  const isAdmin = isShopAdminForAccount(adminSession.session, gateData.phone);
  const isSuperAdmin = isAdmin && adminSession.session.isSuper === true;
  const [adminLoginPhone, setAdminLoginPhone] = useState('');
  const adminLoginAvailable = adminLoginPhone !== '' && adminLoginPhone === gateData.phone;
  const [adminLoginOpen, setAdminLoginOpen] = useState(false);

  const { page, selectedProduct, initialAdminSection, catalogState, cartOpen, navigation } =
    useShopNavigation({ tg, enabled: authorized, onBack: haptic });

  useEffect(() => {
    if (authorized && settingsLoaded && adminSession.ready && page === 'admin' && !isAdmin) navigation.reset();
  }, [adminSession.ready, authorized, isAdmin, navigation, page, settingsLoaded]);

  // This phone may sign in as a shop administrator: offer the password prompt.
  useEffect(() => {
    if (!authorized || !adminSession.ready || isAdmin) {
      setAdminLoginPhone('');
      return undefined;
    }
    const phone = gateData.phone;
    let cancelled = false;
    adminHasAccess(phone, 'shop')
      .then((allowed) => { if (!cancelled) setAdminLoginPhone(allowed === true ? phone : ''); })
      .catch(() => { if (!cancelled) setAdminLoginPhone(''); });
    return () => { cancelled = true; };
  }, [adminSession.checkedAt, adminSession.ready, authorized, gateData.phone, isAdmin]);

  // ─── Дані з Supabase ─────────────────────────────────
  const [products, setProducts] = useState(() => initialCatalogCache || []);
  const [loading, setLoading] = useState(() => !initialCatalogCache);
  const [loadError, setLoadError] = useState(supabaseConfigError);
  const productsRef = useRef(products);
  const catalogRequestRef = useRef(null);
  const [cacheWriter] = useState(() => createCatalogCacheWriter(saveCatalogCache));
  const commitProducts = useCallback((next, cache = true) => {
    if (next === productsRef.current) return;
    productsRef.current = next;
    setProducts(next);
    if (cache) cacheWriter.schedule(next);
  }, [cacheWriter]);

  // ─── Кошик (зберігається на пристрої до оформлення або очищення) ──
  const [cart, setCart] = useState([]);
  const latestCart = useRef(null);
  const [cartStorageReadyKey, setCartStorageReadyKey] = useState('');
  const activeCartStorageKey = useMemo(
    () => (authorized ? cartStorageKey(gateData.phone) : ''),
    [authorized, gateData.phone]
  );

  const categories = useMemo(() => (
    [...new Set(products.map((product) => product.category).filter(Boolean))].sort()
  ), [products]);

  const cartQtyByProductId = useMemo(
    () => new Map(cart.map((item) => [item.id, item.qty])),
    [cart]
  );

  const cartTotal = useMemo(
    () => cart.reduce((sum, item) => sum + Number(item.price) * item.qty, 0),
    [cart]
  );

  const cartCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.qty, 0),
    [cart]
  );

  const startAccessSession = useCallback((accessLog) => {
    const id = Number.parseInt(accessLog?.id, 10);
    if (!Number.isSafeInteger(id) || id < 1) return;

    const startedAt = Date.parse(accessLog.created_at || '');
    setAccessSession({
      id,
      startedAt: Number.isFinite(startedAt) ? startedAt : Date.now(),
    });
  }, []);

  useEffect(() => {
    if (!authorized || !accessSession?.id) return undefined;

    let elapsedMilliseconds = Math.max(0, Date.now() - accessSession.startedAt);
    let visibleSince = document.visibilityState === 'hidden' ? null : Date.now();
    let lastSavedSeconds = -1;

    const persistDuration = (ended = false) => {
      if (visibleSince !== null) {
        elapsedMilliseconds += Math.max(0, Date.now() - visibleSince);
        visibleSince = Date.now();
      }

      const seconds = Math.round(elapsedMilliseconds / 1000);
      if (!ended && seconds === lastSavedSeconds) return;
      lastSavedSeconds = seconds;

      updateAccessLogSession(accessSession.id, seconds, { ended })
        .catch((error) => console.warn('access session duration update error:', error));
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        persistDuration(true);
        visibleSince = null;
        return;
      }

      visibleSince = Date.now();
    };

    const handlePageHide = () => persistDuration(true);

    const saveInterval = window.setInterval(() => persistDuration(false), 30_000);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.clearInterval(saveInterval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
      persistDuration(true);
    };
  }, [accessSession, authorized]);

  useEffect(() => {
    if (!activeCartStorageKey) {
      setCart([]);
      setCartStorageReadyKey('');
      return;
    }

    setCart(loadStoredCart(activeCartStorageKey));
    setCartStorageReadyKey(activeCartStorageKey);
  }, [activeCartStorageKey]);

  useLayoutEffect(() => {
    latestCart.current = { key: activeCartStorageKey, items: cart };
  }, [activeCartStorageKey, cart]);

  useEffect(() => {
    if (activeCartStorageKey && cartStorageReadyKey === activeCartStorageKey) {
      saveCart(activeCartStorageKey, cart);
    }
  }, [activeCartStorageKey, cart, cartStorageReadyKey]);

  useEffect(() => {
    let frame = 0;

    const setViewportHeight = () => {
      frame = 0;
      const viewportHeight = window.visualViewport?.height || window.innerHeight;
      document.documentElement.style.setProperty('--app-height', `${viewportHeight}px`);
    };

    const scheduleViewportHeight = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(setViewportHeight);
    };

    setViewportHeight();
    window.addEventListener('resize', scheduleViewportHeight);
    window.visualViewport?.addEventListener('resize', scheduleViewportHeight);

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', scheduleViewportHeight);
      window.visualViewport?.removeEventListener('resize', scheduleViewportHeight);
    };
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty('--brand-color', defaultBrandColor);
    document.documentElement.style.setProperty('--brand-price-color', darkenHex(defaultBrandColor));
    document.documentElement.style.setProperty('--brand-rgb', hexToRgb(defaultBrandColor));
    localStorage.setItem(BRAND_COLORS_STORAGE_KEY, JSON.stringify(brandColors));
  }, [brandColors, defaultBrandColor]);

  useEffect(() => {
    if (!storedUser) return undefined;

    let cancelled = false;
    let retryTimer = null;
    let attempts = 0;

    const checkStoredAccess = async () => {
      try {
        const catalogUser = await fetchCatalogUserAccess(storedUser.phone);
        if (cancelled) return;
        if (catalogUser?.is_approved && !catalogUser.is_blocked) {
          const currentUser = {
            phone: catalogUser.phone,
            lastName: String(catalogUser.last_name || storedUser.lastName || '').trim(),
          };
          // Keep the local identity in sync with administrator edits.
          setGateData(currentUser);
          localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(currentUser));
          setAuthorized(true);
          setAccessChecked(true);
          if (!storedAccessLoggedRef.current) {
            storedAccessLoggedRef.current = true;
            logAccess({
              phone: currentUser.phone,
              lastName: currentUser.lastName,
              tgUserId: user?.id,
            })
              .then(startAccessSession)
              .catch((error) => console.warn('stored user access log error:', error));
          }
          return;
        }
        // Keep only a local identity hint for the next launch. It does not
        // grant access: the user still sees the gate until an administrator
        // changes is_approved in Supabase.
        setGateData({ phone: '', lastName: '' });
        setAccessChecked(true);
      } catch (error) {
        console.warn('stored user access check error:', error);
        if (cancelled) return;

        // A network hiccup must not immediately throw a previously approved
        // visitor back to the gate. Retries still require a successful server
        // response before restoring the session.
        if (attempts < 2) {
          const delay = 500 * (2 ** attempts);
          attempts += 1;
          retryTimer = window.setTimeout(checkStoredAccess, delay);
          return;
        }

        setAccessChecked(true);
      }
    };

    checkStoredAccess();

    return () => {
      cancelled = true;
      if (retryTimer) window.clearTimeout(retryTimer);
    };
  }, [storedUser, user?.id]);

  const applyRemoteSettings = useCallback((settings) => {
    if (!settings || typeof settings !== 'object') return false;

    remoteSettingsRef.current = settings;
    const normalized = normalizeAppSettings(settings);
    setBrandColors(normalized.brandColors);
    setBrandDiscounts(normalized.brandDiscounts);
    setAdminPhones(normalized.adminPhones);
    setPaymentDetails(normalized.paymentDetails);
    setPaymentIban(normalized.paymentIban);
    setPaymentCardColor(normalized.paymentCardColor);
    setPaymentTaxId(normalized.paymentTaxId);
    setPaymentExtraDetails(normalized.paymentExtraDetails);
    setPaymentCardVisibility(normalized.paymentCardVisibility);
    setAdminSectionOrder(normalized.adminSectionOrder);
    setOrderIssueTemplate(normalized.orderIssueTemplate);
    return true;
  }, []);

  useEffect(() => {
    settingsSnapshotRef.current = {
      brandColors,
      brandDiscounts,
      adminPhones,
      paymentDetails,
      paymentIban,
      paymentCardColor,
      paymentTaxId,
      paymentExtraDetails,
      paymentCardVisibility,
      adminSectionOrder,
      orderIssueTemplate,
    };
  }, [adminPhones, adminSectionOrder, brandColors, brandDiscounts, orderIssueTemplate, paymentCardColor, paymentCardVisibility, paymentDetails, paymentExtraDetails, paymentIban, paymentTaxId]);

  const persistSettings = useCallback((settings) => {
    const write = settingsSaveChainRef.current.catch(() => {}).then(() => saveAppSettings(settings));
    settingsSaveChainRef.current = write;
    return write;
  }, []);

  const queueSaveSettings = useCallback((settings) => {
    const normalized = normalizeAppSettings({ ...settingsSnapshotRef.current, ...settings });

    if (saveSettingsTimeoutRef.current) {
      window.clearTimeout(saveSettingsTimeoutRef.current);
    }

    saveSettingsTimeoutRef.current = window.setTimeout(async () => {
      try {
        await persistSettings({ ...remoteSettingsRef.current, ...normalized });
        setRemoteSettingsFound(true);
      } catch (error) {
        console.warn('saveAppSettings error:', error);
      }
    }, 350);
  }, [persistSettings]);

  useEffect(() => () => {
    if (saveSettingsTimeoutRef.current) {
      window.clearTimeout(saveSettingsTimeoutRef.current);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    fetchAppSettings()
      .then((settings) => {
        if (cancelled) return;
        if (applyRemoteSettings(settings)) {
          setRemoteSettingsFound(true);
        }
      })
      .catch((error) => {
        console.warn('fetchAppSettings error:', error);
      })
      .finally(() => {
        if (!cancelled) {
          setSettingsLoaded(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [applyRemoteSettings]);

  useEffect(() => {
    if (!settingsLoaded) return undefined;

    return subscribeToAppSettings((settings) => {
      if (applyRemoteSettings(settings)) {
        setRemoteSettingsFound(true);
      }
    });
  }, [applyRemoteSettings, settingsLoaded]);

  const setBrandColorForBrand = useCallback((brand, color) => {
    const key = String(brand || '').trim();
    if (!key || !isHexColor(color)) return;

    const nextBrandColors = {
      ...brandColors,
      [key]: color,
    };

    setBrandColors(nextBrandColors);
    queueSaveSettings({
      brandColors: nextBrandColors,

      adminPhones,
      paymentDetails,
      paymentIban,
      paymentCardColor,
      paymentTaxId,
      paymentExtraDetails,
      paymentCardVisibility,
    });
  }, [adminPhones, brandColors, paymentCardColor, paymentCardVisibility, paymentDetails, paymentExtraDetails, paymentIban, paymentTaxId, queueSaveSettings]);

  const setBrandDiscountForBrand = useCallback((brand, discount) => {
    const key = String(brand || '').trim();
    const nextDiscounts = normalizeBrandDiscounts({ ...brandDiscounts, [key]: discount });
    if (!key || nextDiscounts[key] === undefined) return;

    setBrandDiscounts(nextDiscounts);
    queueSaveSettings({ brandDiscounts: nextDiscounts });
  }, [brandDiscounts, queueSaveSettings]);

  const setPaymentDetailsSetting = useCallback((value) => {
    const nextPaymentDetails = String(value || '').slice(0, 180);

    setPaymentDetails(nextPaymentDetails);
    queueSaveSettings({
      brandColors,
      adminPhones,
      paymentDetails: nextPaymentDetails,
      paymentIban,
      paymentCardColor,
      paymentTaxId,
      paymentExtraDetails,
      paymentCardVisibility,
    });
  }, [adminPhones, brandColors, paymentCardColor, paymentCardVisibility, paymentExtraDetails, paymentIban, paymentTaxId, queueSaveSettings]);

  const setPaymentIbanSetting = useCallback((value) => {
    const nextPaymentIban = String(value || '')
      .toLocaleUpperCase('uk-UA')
      .replace(/\s+/g, '')
      .slice(0, 34);

    setPaymentIban(nextPaymentIban);
    queueSaveSettings({
      brandColors,
      adminPhones,
      paymentDetails,
      paymentIban: nextPaymentIban,
      paymentCardColor,
      paymentTaxId,
      paymentExtraDetails,
      paymentCardVisibility,
    });
  }, [adminPhones, brandColors, paymentCardColor, paymentCardVisibility, paymentDetails, paymentExtraDetails, paymentTaxId, queueSaveSettings]);

  const setPaymentCardColorSetting = useCallback((value) => {
    if (!isHexColor(value)) return;

    const nextPaymentCardColor = value.toUpperCase();
    setPaymentCardColor(nextPaymentCardColor);
    queueSaveSettings({
      brandColors,
      adminPhones,
      paymentDetails,
      paymentIban,
      paymentCardColor: nextPaymentCardColor,
      paymentTaxId,
      paymentExtraDetails,
      paymentCardVisibility,
    });
  }, [adminPhones, brandColors, paymentCardVisibility, paymentDetails, paymentExtraDetails, paymentIban, paymentTaxId, queueSaveSettings]);

  const setPaymentTaxIdSetting = useCallback((value) => {
    const nextPaymentTaxId = String(value || '').replace(/\s+/g, '').slice(0, 16);

    setPaymentTaxId(nextPaymentTaxId);
    queueSaveSettings({
      brandColors,
      adminPhones,
      paymentDetails,
      paymentIban,
      paymentCardColor,
      paymentTaxId: nextPaymentTaxId,
      paymentExtraDetails,
      paymentCardVisibility,
    });
  }, [adminPhones, brandColors, paymentCardColor, paymentCardVisibility, paymentDetails, paymentExtraDetails, paymentIban, queueSaveSettings]);

  const setPaymentExtraDetailsSetting = useCallback((value) => {
    const nextPaymentExtraDetails = String(value || '').slice(0, 280);

    setPaymentExtraDetails(nextPaymentExtraDetails);
    queueSaveSettings({
      brandColors,
      adminPhones,
      paymentDetails,
      paymentIban,
      paymentCardColor,
      paymentTaxId,
      paymentExtraDetails: nextPaymentExtraDetails,
      paymentCardVisibility,
    });
  }, [adminPhones, brandColors, paymentCardColor, paymentCardVisibility, paymentDetails, paymentIban, paymentTaxId, queueSaveSettings]);

  const setPaymentCardVisibilitySetting = useCallback((key, visible) => {
    if (!(key in DEFAULT_PAYMENT_CARD_VISIBILITY)) return;

    const nextPaymentCardVisibility = {
      ...paymentCardVisibility,
      [key]: Boolean(visible),
    };

    setPaymentCardVisibility(nextPaymentCardVisibility);
    queueSaveSettings({
      brandColors,
      adminPhones,
      paymentDetails,
      paymentIban,
      paymentCardColor,
      paymentTaxId,
      paymentExtraDetails,
      paymentCardVisibility: nextPaymentCardVisibility,
    });
  }, [adminPhones, brandColors, paymentCardColor, paymentCardVisibility, paymentDetails, paymentExtraDetails, paymentIban, paymentTaxId, queueSaveSettings]);

  const setAdminSectionOrderSetting = useCallback((value) => {
    const nextOrder = normalizeAdminSectionOrder(value);
    setAdminSectionOrder(nextOrder);
    queueSaveSettings({ adminSectionOrder: nextOrder });
  }, [queueSaveSettings]);

  const saveOrderIssueTemplate = useCallback(async (value) => {
    const problem = validateOrderIssueTemplate(value);
    if (problem) throw new Error(problem);
    // Include the current settings and cancel an older queued write so it cannot
    // later replace the confirmed template with a stale value.
    window.clearTimeout(saveSettingsTimeoutRef.current);
    const normalized = normalizeAppSettings({ ...settingsSnapshotRef.current, orderIssueTemplate: value });
    const saved = await persistSettings({ ...remoteSettingsRef.current, ...normalized });
    remoteSettingsRef.current = saved;
    settingsSnapshotRef.current = normalized;
    setOrderIssueTemplate(value);
    setRemoteSettingsFound(true);
  }, [persistSettings]);

  useEffect(() => {
    if (
      !authorized ||
      !isAdmin ||
      !settingsLoaded ||
      remoteSettingsFound ||
      localSettingsMigrationRef.current
    ) {
      return;
    }

    const hasLocalSettings = Object.keys(brandColors).length > 0;

    if (!hasLocalSettings) return;

    localSettingsMigrationRef.current = true;
    queueSaveSettings({
      brandColors,
      adminPhones,
      paymentDetails,
      paymentIban,
      paymentCardColor,
      paymentTaxId,
      paymentExtraDetails,
      paymentCardVisibility,
    });
  }, [adminPhones, authorized, brandColors, isAdmin, paymentCardColor, paymentCardVisibility, paymentDetails, paymentExtraDetails, paymentIban, paymentTaxId, queueSaveSettings, remoteSettingsFound, settingsLoaded]);

  // ─── Завантаження даних з Supabase ───────────────────
  const loadData = useCallback(async ({ keepCachedCatalog = false } = {}) => {
    const request = { changes: [] };
    catalogRequestRef.current = request;
    if (!keepCachedCatalog) setLoading(true);
    setLoadError('');
    try {
      const productsData = await fetchProducts();
      if (catalogRequestRef.current !== request) return;
      // Replay events received during this request over its potentially older snapshot.
      commitProducts(applyProductChanges(sortProducts(productsData), request.changes));
    } catch (error) {
      if (catalogRequestRef.current !== request) return;
      if (!keepCachedCatalog) {
        commitProducts([], false);
        setLoadError(error.message || 'Не вдалося завантажити дані.');
      } else {
        console.warn('catalog background refresh error:', error);
      }
    } finally {
      if (catalogRequestRef.current === request) {
        catalogRequestRef.current = null;
        setLoading(false);
      }
    }
  }, [commitProducts]);

  useEffect(() => {
    if (!authorized) return undefined;
    const cachedCatalog = loadStoredCatalogCache();
    if (cachedCatalog) {
      commitProducts(cachedCatalog, false);
      setLoading(false);
    }
    const buffer = createProductEventBuffer((events) => {
      commitProducts(applyProductChanges(productsRef.current, events));
    });
    const unsubscribe = subscribeToProducts((event) => {
      catalogRequestRef.current?.changes.push(event);
      buffer.push(event);
    });
    loadData({ keepCachedCatalog: Boolean(cachedCatalog) });
    const flush = () => { buffer.flush(); cacheWriter.flush(); };
    const onVisibilityChange = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      unsubscribe();
      catalogRequestRef.current = null;
      flush();
      buffer.cancel();
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [authorized, cacheWriter, commitProducts, loadData]);

  // All ways of returning from administration (including browser/Telegram Back)
  // refresh the catalog, not just the in-page arrow.
  const previousPageRef = useRef(page);
  useEffect(() => {
    if (authorized && previousPageRef.current === 'admin' && page === 'catalog') {
      loadData({ keepCachedCatalog: true });
    }
    previousPageRef.current = page;
  }, [authorized, loadData, page]);

  // Keep persisted carts aligned with availability, base prices and brand discounts.
  useEffect(() => {
    if (!products.length) return;
    const byId = new Map(products.map((product) => [product.id, product]));
    setCart((current) => current.filter((item) => !isComingSoon(byId.get(item.id))).map((item) => {
      const product = byId.get(item.id);
      return product ? { ...item, price: getProductDiscountedPrice(product, brandDiscounts), name: product.name } : item;
    }));
  }, [brandDiscounts, products, cartStorageReadyKey]);

  // ─── Кошик ───────────────────────────────────────────
  const addToCart = useCallback(
    (product) => {
      if (isComingSoon(product) || isComingSoon(products.find((p) => p.id === product.id))) return;
      haptic('medium');
      setCart((prev) => {
        const existing = prev.find((i) => i.id === product.id);
        if (existing) {
          return prev.map((i) =>
            i.id === product.id ? { ...i, qty: i.qty + 1 } : i
          );
        }
        return [
          ...prev,
          {
            id: product.id,
            name: product.name,
            price: getProductDiscountedPrice(product, brandDiscounts),
            sku: product.sku,
            thumbnail_url: product.thumbnail_url,
            qty: 1,
          },
        ];
      });
    },
    [brandDiscounts, haptic, products]
  );

  const updateQty = useCallback(
    (productId, delta) => {
      if (delta > 0 && isComingSoon(products.find((p) => p.id === productId))) return;
      haptic('light');
      setCart((prev) =>
        prev
          .map((i) =>
            i.id === productId
              ? { ...i, qty: Math.max(0, i.qty + delta) }
              : i
          )
          .filter((i) => i.qty > 0)
      );
    },
    [haptic, products]
  );

  const handleOrderSuccess = useCallback((order, ordered) => {
    // Persist before showing the confirmation, even if Back closed the drawer.
    const sameAccount = latestCart.current.key === activeCartStorageKey;
    const current = sameAccount ? latestCart.current.items : loadStoredCart(activeCartStorageKey);
    const remaining = remainingCart(current, ordered);
    saveCart(activeCartStorageKey, remaining, { confirmed: true });
    if (!sameAccount) return;
    setCart(remaining);

    const currentLastName = String(order?.last_name || '').trim();
    const orderPhone = normalizePhoneInput(order?.phone);

    if (currentLastName && orderPhone && orderPhone === normalizePhoneInput(gateData.phone)) {
      const currentUser = { phone: gateData.phone, lastName: currentLastName };
      setGateData(currentUser);
      try {
        localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(currentUser));
      } catch { /* A confirmed order is still successful if storage is full. */ }
    }

    hapticNotification('success');
  }, [activeCartStorageKey, gateData.phone, hapticNotification]);

  const clearCart = useCallback(() => {
    haptic('medium');
    setCart([]);
    navigation.closeCart();
  }, [haptic, navigation]);

  // ─── Навігація ───────────────────────────────────────
  const openProduct = useCallback((product) => {
    haptic('light');
    navigation.openProduct(product);
  }, [haptic, navigation]);

  const goBack = useCallback(() => {
    haptic('light');
    navigation.back();
  }, [haptic, navigation]);

  const openAdmin = useCallback((section = 'details') => {
    if (!isAdmin || !canOpenShopAdminSection(section, isSuperAdmin)) return;
    haptic('light');
    navigation.openAdmin(section);
  }, [haptic, isAdmin, isSuperAdmin, navigation]);

  const closeAdmin = goBack;

  const loginShopAdmin = async (password) => {
    const session = await adminSession.login(password);
    if (!session || isShopAdminForAccount(session, gateData.phone)) return session;
    void adminSession.logout();
    throw new Error('Цей пароль не надає доступу до магазину для поточного номера.');
  };

  // ─── Гейт ────────────────────────────────────────────
  const handleAuthorized = useCallback((data) => {
    const userData = {
      phone: normalizePhoneInput(data.phone),
      lastName: String(data.lastName || '').trim(),
    };

    hapticNotification('success');
    // A pending record lets the app re-check the same phone on the next
    // launch. Automatic entry still happens only after server approval.
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(userData));
    setGateData(userData);
    startAccessSession(data?.accessLog);
    setAuthorized(true);
  }, [hapticNotification, startAccessSession]);

  const openCart = useCallback(() => {
    haptic('medium');
    navigation.openCart();
  }, [haptic, navigation]);

  const logoutAdmin = adminSession.logout;
  const handleLogout = useCallback(() => {
    haptic('light');
    void logoutAdmin();
    setAdminLoginOpen(false);
    setAdminLoginPhone('');
    localStorage.removeItem(USER_STORAGE_KEY);
    setAuthorized(false);
    setAccessSession(null);
    setAccessChecked(true);
    setGateData({ phone: '', lastName: '' });
    navigation.reset();
    setCart([]);
  }, [haptic, logoutAdmin, navigation]);

  // ─── Рендер ──────────────────────────────────────────

  if (!accessChecked) {
    return <div className="gate-page" aria-busy="true" />;
  }

  if (!authorized) {
    return (
      <GatePage
        onAuthorized={handleAuthorized}
        tgUserId={user?.id}
      />
    );
  }

  const lite = navigator.connection?.saveData || navigator.deviceMemory <= 2 || navigator.hardwareConcurrency <= 2;
  return (
    <div className={`app-shell${page === 'catalog' ? ' app-shell--catalog' : ''}${lite ? ' app-shell--lite' : ''}`}>
      {page === 'catalog' && !lite && <ShopSnowfall />}
      {page === 'catalog' && (
        <CatalogPage
          products={products}
          categories={categories}
          loading={loading}
          error={loadError}
          onProductClick={openProduct}
          onAddToCart={addToCart}
          cartCount={cartCount}
          cartTotal={cartTotal}
          onCartClick={openCart}
          onClearCart={clearCart}
          cartQtyByProductId={cartQtyByProductId}
          onUpdateQty={updateQty}
          isAdmin={isAdmin}
          isSuperAdmin={isSuperAdmin}
          onAdminClick={openAdmin}
          adminLoginAvailable={adminLoginAvailable}
          onAdminLogin={() => setAdminLoginOpen(true)}
          savedState={catalogState}
          onSaveState={navigation.saveCatalogState}
          brandColors={brandColors}
          brandDiscounts={brandDiscounts}
          defaultBrandColor={defaultBrandColor}
          userName={gateData.lastName}
          onLogout={handleLogout}
        />
      )}

      {page === 'product' && selectedProduct && (
        <React.Suspense fallback={<div className="gate-page" aria-busy="true" />}>
          <ProductPage
            productId={selectedProduct.id}
            initialProduct={selectedProduct}
            onBack={goBack}
            onAddToCart={addToCart}
            brandDiscounts={brandDiscounts}
          />
        </React.Suspense>
      )}

      {page === 'admin' && isAdmin && (
        <React.Suspense fallback={<div className="gate-page" aria-busy="true" />}>
          <AdminPage
            onBack={closeAdmin}
            brandColors={brandColors}
            onBrandColorChange={setBrandColorForBrand}
            brandDiscounts={brandDiscounts}
            onBrandDiscountChange={setBrandDiscountForBrand}
            orderIssueTemplate={orderIssueTemplate}
            onOrderIssueTemplateChange={saveOrderIssueTemplate}
            defaultBrandColor={DEFAULT_BRAND_COLOR}
            paymentDetails={paymentDetails}
            paymentIban={paymentIban}
            onPaymentDetailsChange={setPaymentDetailsSetting}
            onPaymentIbanChange={setPaymentIbanSetting}
            paymentCardColor={paymentCardColor}
            onPaymentCardColorChange={setPaymentCardColorSetting}
            paymentTaxId={paymentTaxId}
            paymentExtraDetails={paymentExtraDetails}
            paymentCardVisibility={paymentCardVisibility}
            onPaymentTaxIdChange={setPaymentTaxIdSetting}
            onPaymentExtraDetailsChange={setPaymentExtraDetailsSetting}
            onPaymentCardVisibilityChange={setPaymentCardVisibilitySetting}
            initialSection={initialAdminSection}
            isSuperAdmin={isSuperAdmin}
            adminSectionOrder={adminSectionOrder}
            onAdminSectionOrderChange={setAdminSectionOrderSetting}
            currentAdminPhone={gateData.phone}
          />
        </React.Suspense>
      )}

      {adminLoginOpen && adminLoginAvailable && !isAdmin && (
        <div className="adm-overlay" role="dialog" aria-modal="true" aria-label="Вхід адміністратора">
          <div className="adm-dialog">
            <div className="adm-dialog-head">
              <h2>Вхід адміністратора</h2>
              <button type="button" className="adm-close" aria-label="Закрити" onClick={() => setAdminLoginOpen(false)}>×</button>
            </div>
            <AdminPasswordForm onLogin={loginShopAdmin} onSuccess={() => setAdminLoginOpen(false)} />
          </div>
        </div>
      )}

      {cartOpen && (
        <React.Suspense fallback={null}>
          <CartDrawer
            storageKey={activeCartStorageKey}
            open={cartOpen}
            onClose={navigation.closeCart}
            cart={cart}
            onUpdateQty={updateQty}
            onClearCart={clearCart}
            total={cartTotal}
            phone={gateData.phone}
            lastName={gateData.lastName}
            tgUserId={user?.id}
            tgUsername={user?.username}
            onOrderSuccess={handleOrderSuccess}
          />
        </React.Suspense>
      )}
    </div>
  );
}
