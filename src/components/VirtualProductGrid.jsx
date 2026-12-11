import React, { useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../company/Icons';
import { SHOP_PEOPLE_LINK } from '../lib/shopSession';
import {
  DESKTOP_COLUMNS, MOBILE_COLUMNS, LEFT_OFFSET, PEOPLE_CARD_HEIGHT, gridRowHeight, gridWindow,
} from '../lib/productGrid';
import { CatalogProductCard } from './CatalogProductCard';

function getColumns() {
  return window.matchMedia('(min-width: 900px)').matches ? DESKTOP_COLUMNS : MOBILE_COLUMNS;
}

function useGridWindow(gridRef, count) {
  const [range, setRange] = useState(() => {
    const columns = getColumns();
    return gridWindow(count, columns, gridRowHeight(window.innerWidth, columns), window.scrollY, window.innerHeight);
  });

  useLayoutEffect(() => {
    const grid = gridRef.current;
    let frame = 0;
    let columns, rowHeight, gridTop, height, previous;
    const update = () => {
      frame = 0;
      const next = gridWindow(count, columns, rowHeight, window.scrollY - gridTop, height);
      if (previous && Object.keys(next).every((key) => previous[key] === next[key])) return;
      previous = next;
      setRange(next);
    };
    const measure = () => {
      if (frame) cancelAnimationFrame(frame);
      const rect = grid.getBoundingClientRect();
      columns = getColumns();
      rowHeight = gridRowHeight(rect.width, columns);
      gridTop = rect.top + window.scrollY;
      height = window.innerHeight;
      update();
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', measure);
    };
  }, [gridRef, count]);

  return range;
}

export function VirtualProductGrid({
  products,
  cartQtyByProductId,
  onProductClick,
  onAddToCart,
  onUpdateQty,
  brandColors,
  brandDiscounts,
  defaultBrandColor,
  onPeopleClick,
}) {
  const gridRef = useRef(null);
  const { columns, rowHeight, start, end, leftStart, leftEnd } = useGridWindow(gridRef, products.length);
  const mobileLayout = columns === MOBILE_COLUMNS;
  const rows = Math.ceil(products.length / columns);
  const totalHeight = mobileLayout
    ? Math.max(LEFT_OFFSET + Math.floor(products.length / columns) * rowHeight, rows * rowHeight)
    : rows * rowHeight;

  function renderCard(index, offsetY) {
    const product = products[index];
    if (!product) return null;
    return (
      <CatalogProductCard
        key={product.id}
        product={product}
        qty={cartQtyByProductId.get(product.id) || 0}
        onProductClick={onProductClick}
        onAddToCart={onAddToCart}
        onUpdateQty={onUpdateQty}
        brandColors={brandColors}
        brandDiscounts={brandDiscounts}
        defaultBrandColor={defaultBrandColor}
        imagePriority={index < (mobileLayout ? 6 : 4) ? 'high' : 'auto'}
        garlandPosition={index}
        offsetY={offsetY}
      />
    );
  }

  return (
    <div
      ref={gridRef}
      className={`virtual-product-grid ${mobileLayout ? 'virtual-product-grid--mobile' : ''}`}
      style={{ '--virtual-row-height': `${rowHeight}px`, height: totalHeight }}
    >
      {mobileLayout && (
        <>
          <div className="virtual-product-grid-mobile-column virtual-product-grid-mobile-column--left">
            <a className="people-card" href={SHOP_PEOPLE_LINK} onClick={onPeopleClick} style={{ height: PEOPLE_CARD_HEIGHT }}>
              <span className="people-card-copy">
                <strong className="people-card-title">Піпл</strong>
                <span className="people-card-description">Структура компанії</span>
              </span>
              <span className="people-card-diagram" aria-hidden="true">
                <span className="people-card-diagram-lead"><Icon name="user" size={15} /></span>
                <span className="people-card-diagram-branch">
                  <span><Icon name="user" size={11} /></span>
                  <span><Icon name="user" size={11} /></span>
                </span>
              </span>
              <span className="people-card-action">
                Відкрити
                <span className="people-card-arrow"><Icon name="chevron" size={15} /></span>
              </span>
            </a>
            {Array.from({ length: leftEnd - leftStart }, (_, i) => {
              const row = leftStart + i;
              return renderCard(row * columns + 1, LEFT_OFFSET + row * rowHeight);
            })}
          </div>
          <div className="virtual-product-grid-mobile-column virtual-product-grid-mobile-column--right">
            {Array.from({ length: end - start }, (_, i) => {
              const row = start + i;
              return renderCard(row * columns, row * rowHeight);
            })}
          </div>
        </>
      )}

      {!mobileLayout && Array.from({ length: end - start }, (_, i) => {
        const row = start + i;
        return (
          <div
            key={row}
            className="virtual-product-grid-row"
            style={{ transform: `translateY(${row * rowHeight}px)` }}
          >
            {Array.from({ length: columns }, (_, column) => renderCard(row * columns + column))}
          </div>
        );
      })}
    </div>
  );
}
