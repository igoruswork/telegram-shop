import { formatPrice, getBrandStyle } from '../lib/display';
import { canOpenShopAdminSection } from '../lib/adminPermissions';
import React, { useState, useMemo, useRef, useCallback, useDeferredValue, useEffect } from 'react';
import { VirtualProductGrid } from '../components/VirtualProductGrid';

function getUserInitials(name) {
  const words = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  return words
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toLocaleUpperCase('uk-UA');
}

const adminShortcuts = [
  { section: 'access', label: 'Входи', icon: 'access' },
  { section: 'orders', label: 'Замовлення', icon: 'orders' },
  { section: 'visibility', label: 'Видимість', icon: 'visibility' },
  { section: 'title', label: 'Налаштування', icon: 'settings' },
];

function HeaderIcon({ children }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

function AdminShortcutIcon({ icon }) {
  if (icon === 'login') {
    return (
      <HeaderIcon>
        <rect x="5" y="11" width="14" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4m-4 4v2" />
      </HeaderIcon>
    );
  }

  if (icon === 'access') {
    return (
      <HeaderIcon>
        <circle cx="9" cy="7.5" r="3.1" />
        <path d="M4.1 19.2c.8-3.6 2.9-5.2 4.9-5.2s4.1 1.6 4.9 5.2" />
        <path d="M15.5 12.5l2 2 3.8-4" />
      </HeaderIcon>
    );
  }

  if (icon === 'orders') {
    return (
      <HeaderIcon>
        <path d="M7.5 3.8h9A1.5 1.5 0 0 1 18 5.3v15l-2.1-1.2-1.9 1.2-2-1.2-2 1.2-1.9-1.2L6 20.3v-15a1.5 1.5 0 0 1 1.5-1.5z" />
        <path d="M9 8.2h6" />
        <path d="M9 12h6" />
        <path d="M9 15.8h4.2" />
      </HeaderIcon>
    );
  }

  if (icon === 'visibility') {
    return (
      <HeaderIcon>
        <path d="M2.8 12s3.4-5.4 9.2-5.4 9.2 5.4 9.2 5.4-3.4 5.4-9.2 5.4S2.8 12 2.8 12z" />
        <circle cx="12" cy="12" r="2.7" />
      </HeaderIcon>
    );
  }

  return (
    <HeaderIcon>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 0 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.2a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 0 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.2a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 0 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3 1.6 1.6 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.2a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 0 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8 1.6 1.6 0 0 0 1.5 1h.2a2 2 0 0 1 0 4h-.2a1.6 1.6 0 0 0-1.4 1z" />
    </HeaderIcon>
  );
}

function LogoutIcon() {
  return (
    <HeaderIcon>
      <path d="M10 5H6.8A2.3 2.3 0 0 0 4.5 7.3v9.4A2.3 2.3 0 0 0 6.8 19H10" />
      <path d="M14 8l4 4-4 4" />
      <path d="M8.5 12H18" />
    </HeaderIcon>
  );
}

export function CatalogPage({
  products,
  categories,
  loading,
  error,
  onProductClick,
  onAddToCart,
  cartCount,
  cartTotal,
  onCartClick,
  onClearCart,
  cartQtyByProductId,
  onUpdateQty,
  isAdmin,
  isSuperAdmin,
  onAdminClick,
  adminLoginAvailable = false,
  onAdminLogin,
  savedState,
  onSaveState,
  brandColors,
  brandDiscounts,
  defaultBrandColor,
  userName,
  onLogout,
}) {
  const [search, setSearch] = useState(savedState?.search || '');
  const [activeCategory, setActiveCategory] = useState(savedState?.activeCategory || 'Всі');
  const [activeSubCategory, setActiveSubCategory] = useState(savedState?.activeSubCategory || 'Всі');
  const [headerCompact, setHeaderCompact] = useState(false);
  const searchRef = useRef(null);
  const deferredSearch = useDeferredValue(search);
  const userInitials = getUserInitials(userName);

  // Відновлення позиції скролу після монтування
  useEffect(() => {
    if (Number.isFinite(savedState?.scrollY)) {
      const frame = requestAnimationFrame(() => {
        window.scrollTo(0, savedState.scrollY);
      });
      return () => cancelAnimationFrame(frame);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const clearSearch = useCallback(() => {
    setSearch('');
    if (searchRef.current) searchRef.current.blur();
  }, []);

  useEffect(() => {
    let frame = 0;
    let scrollTimer = 0;
    const resumeMotion = () => {
      document.documentElement.classList.remove('catalog-scrolling');
      scrollTimer = 0;
    };

    const updateHeaderState = () => {
      frame = 0;
      const scrollY = window.scrollY || document.documentElement.scrollTop || 0;
      setHeaderCompact(scrollY > 96);
    };

    const requestUpdate = (event) => {
      if (event.type === 'scroll') {
        if (!scrollTimer) document.documentElement.classList.add('catalog-scrolling');
        window.clearTimeout(scrollTimer);
        scrollTimer = window.setTimeout(resumeMotion, 150);
      }
      if (frame) return;
      frame = window.requestAnimationFrame(updateHeaderState);
    };

    updateHeaderState();
    window.addEventListener('scroll', requestUpdate, { passive: true });
    window.addEventListener('resize', requestUpdate);

    return () => {
      window.clearTimeout(scrollTimer);
      resumeMotion();
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', requestUpdate);
      window.removeEventListener('resize', requestUpdate);
    };
  }, []);

  const scrollToTop = useCallback(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleCategoryClick = (cat) => {
    setActiveCategory(cat);
    setActiveSubCategory('Всі');
  };

  const saveState = useCallback(() => {
    onSaveState?.({ search, scrollY: window.scrollY, activeCategory, activeSubCategory });
  }, [onSaveState, search, activeCategory, activeSubCategory]);

  const handleProductClick = useCallback((product) => {
    saveState();
    onProductClick(product);
  }, [onProductClick, saveState]);

  const handleAdminClick = (section) => { saveState(); onAdminClick(section); };
  const handleCartClick = () => { saveState(); onCartClick(); };

  const subCategories = useMemo(() => {
    if (activeCategory === 'Всі') return [];
    const subset = products.filter((p) => p.category === activeCategory);
    const unique = [...new Set(subset.map((p) => p.p_category).filter(Boolean))].sort();
    return unique;
  }, [products, activeCategory]);

  const allSubCategories = useMemo(() => {
    if (subCategories.length === 0) return [];
    return ['Всі', ...subCategories];
  }, [subCategories]);

  const filtered = useMemo(() => {
    let result = products;

    if (deferredSearch.trim()) {
      const words = deferredSearch.toLowerCase().trim().split(/\s+/);
      result = result.filter((p) => {
        const haystack = `${p.name || ''} ${p.sku || ''} ${p.category || ''} ${p.p_category || ''}`.toLowerCase();
        return words.every((w) => haystack.includes(w));
      });
    } else {
      if (activeCategory !== 'Всі') {
        result = result.filter((p) => p.category === activeCategory);
      }

      if (activeCategory !== 'Всі' && activeSubCategory !== 'Всі') {
        result = result.filter((p) => p.p_category === activeSubCategory);
      }
    }

    return result;
  }, [products, activeCategory, activeSubCategory, deferredSearch]);

  const allCategories = useMemo(() => ['Всі', ...categories], [categories]);

  return (
    <div>
      {/* Header */}
      <div className={`header catalog-header ${headerCompact ? 'catalog-header--compact' : ''}`}>
        <div className={`catalog-search-row ${isAdmin || adminLoginAvailable ? 'catalog-search-row--admin' : ''}`}>
          {onLogout && (
            <div className="catalog-user-session">
              <button
                type="button"
                className="catalog-logout-btn"
                aria-label="Вийти"
                title="Вийти"
                onClick={onLogout}
              >
                <LogoutIcon />
              </button>
              {userInitials && (
                <span className="catalog-user-avatar" aria-label={userName || 'Користувач'}>
                  {userInitials}
                </span>
              )}
            </div>
          )}
          {adminLoginAvailable && !isAdmin && (
            <div className="catalog-admin-shortcuts">
              <button
                type="button"
                className="catalog-search-admin-btn"
                aria-label="Вхід адміністратора"
                title="Вхід адміністратора"
                onClick={onAdminLogin}
              >
                <AdminShortcutIcon icon="login" />
              </button>
            </div>
          )}
          {isAdmin && (
            <div className="catalog-admin-shortcuts" aria-label="Швидкі дії адміна">
              {adminShortcuts.filter((shortcut) => canOpenShopAdminSection(shortcut.section, isSuperAdmin)).map((shortcut) => (
                <button
                  key={shortcut.section}
                  type="button"
                  className="catalog-search-admin-btn"
                  aria-label={shortcut.label}
                  title={shortcut.label}
                  onClick={() => handleAdminClick(shortcut.section)}
                >
                  <AdminShortcutIcon icon={shortcut.icon} />
                </button>
              ))}
            </div>
          )}
          <div className="search-wrap catalog-search-wrap">
            <svg className="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              ref={searchRef}
              className="search-input"
              type="text"
              inputMode="search"
              placeholder="Пошук товарів…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button
                type="button"
                className="search-clear"
                aria-label="Очистити пошук"
                onClick={clearSearch}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            )}
          </div>
        </div>
      </div>

      <button
        type="button"
        className={`scroll-top-fab ${headerCompact ? 'is-active' : ''}`}
        aria-label="Повернутися на початок каталогу"
        title="Повернутися на початок"
        aria-hidden={!headerCompact}
        tabIndex={headerCompact ? 0 : -1}
        onClick={scrollToTop}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 19V5" />
          <path d="M5 12l7-7 7 7" />
        </svg>
        <span>Вгору</span>
      </button>

      {/* Категорії */}
      <div className="categories-scroll">
        {allCategories.map((cat, index) => (
          <button
            key={cat}
            type="button"
            className={`category-chip ${activeCategory === cat ? 'active' : ''}`}
            style={{
              ...getBrandStyle(cat, brandColors, defaultBrandColor),
              '--category-chip-delay': `${index * 180}ms`,
            }}
            onClick={() => handleCategoryClick(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Підкатегорії */}
      {activeCategory !== 'Всі' && allSubCategories.length > 1 && (
        <div className="categories-scroll" style={{ paddingTop: 4, paddingBottom: 12 }}>
          {allSubCategories.map((sub) => (
            <button
              key={sub}
              type="button"
              className={`category-chip ${activeSubCategory === sub ? 'active' : ''}`}
              onClick={() => setActiveSubCategory(sub)}
              style={{
                ...getBrandStyle(activeCategory, brandColors, defaultBrandColor),
                ...(activeSubCategory === sub ? {} : { background: 'rgba(255,255,255,0.5)', borderColor: 'rgba(14,165,233,0.1)' }),
              }}
            >
              {sub}
            </button>
          ))}
        </div>
      )}

      {/* Товари */}
      {loading ? (
        <div className="loading-grid">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="skeleton-card">
              <div className="skeleton-img" />
              <div className="skeleton-body">
                <div className="skeleton-line" />
                <div className="skeleton-line short" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="no-results" style={{ paddingTop: 48 }}>
          <div style={{ fontSize: 40, marginBottom: 8 }}>⚠️</div>
          <div style={{ maxWidth: 420, margin: '0 auto' }}>{error}</div>
        </div>
      ) : (
        <>
          {filtered.length === 0 && (
            <div className="no-results">
              <div style={{ fontSize: 40, marginBottom: 8 }}>🔍</div>
              Нічого не знайдено
            </div>
          )}

          {filtered.length > 0 && (
            <VirtualProductGrid
              products={filtered}
              cartQtyByProductId={cartQtyByProductId}
              onProductClick={handleProductClick}
              onAddToCart={onAddToCart}
              onUpdateQty={onUpdateQty}
              brandColors={brandColors}
              brandDiscounts={brandDiscounts}
              defaultBrandColor={defaultBrandColor}
              onPeopleClick={saveState}
            />
          )}
        </>
      )}

      {/* FAB кошика */}
      {cartCount > 0 && (
        <div className="cart-fab-bar">
          <button
            type="button"
            className="cart-clear-btn"
            aria-label="Скинути кошик"
            title="Скинути кошик"
            onClick={onClearCart}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 6h18" />
              <path d="M8 6V4h8v2" />
              <path d="M19 6l-1 14H6L5 6" />
              <path d="M10 11v5M14 11v5" />
            </svg>
            <span>Скинути</span>
          </button>
          <button
            type="button"
            className="cart-fab"
            aria-label="Відкрити кошик"
            onClick={handleCartClick}
          >
            <div className="cart-fab-left">
              <span className="cart-fab-count">{cartCount}</span>
              <span>Кошик</span>
            </div>
            <div>{formatPrice(cartTotal)} ₴</div>
          </button>
        </div>
      )}
    </div>
  );
}
