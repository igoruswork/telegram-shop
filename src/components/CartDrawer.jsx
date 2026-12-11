import { formatPrice } from '../lib/display';
import './CartDrawer.css';
import React, { useEffect, useState } from 'react';
import { submitCheckout } from '../lib/checkout';
import { createOrder } from '../lib/supabase';
import { useSingleTap } from '../lib/useSingleTap';
import { SafeImage } from './SafeImage';

export function CartDrawer({
  storageKey,
  open,
  onClose,
  cart,
  onUpdateQty,
  onClearCart,
  total,
  phone,
  lastName,
  tgUserId,
  tgUsername,
  onOrderSuccess,
}) {
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');
  const bindSingleTap = useSingleTap();

  useEffect(() => {
    if (!success || !open) return;
    const timer = window.setTimeout(onClose, 2500);
    return () => window.clearTimeout(timer);
  }, [success, open, onClose]);

  if (!open) return null;

  const handleSubmit = async () => {
    if (submitting || success || cart.length === 0) return;

    setSubmitting(true);
    setError('');

    try {
      const order = await submitCheckout(storageKey, cart, (checkoutId) => createOrder({
        checkoutId,
        tgUserId,
        tgUsername,
        phone,
        lastName,
        items: cart.map((i) => ({
          id: i.id,
          name: i.name,
          qty: i.qty,
          price: Number(i.price),
          sku: i.sku || '',
        })),
        total,
      }));

      onOrderSuccess(order, cart);
      setSuccess(true);
    } catch (err) {
      setError(err.message || 'Помилка відправки. Спробуйте ще раз.');
    } finally {
      setSubmitting(false);
    }
  };

  if (success) {
    return (
      <div className="success-overlay" role="status">
        <div className="success-overlay-content">
          <div className="success-overlay-icon">✅</div>
          <div className="success-overlay-title">Замовлення надіслано!</div>
          <div className="success-overlay-text">
            Менеджер зв'яжеться з вами для уточнення деталей та оплати
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div
        className="cart-overlay"
        {...bindSingleTap(onClose, { preventDefault: true })}
      />

      <div className="cart-drawer">
        <div className="cart-drawer-handle" />

        <div className="cart-drawer-header">
          <div className="cart-drawer-title">Кошик</div>
          <button
            type="button"
            className="cart-drawer-close"
            aria-label="Закрити кошик"
            {...bindSingleTap(onClose, { preventDefault: true })}
          >
            ✕
          </button>
        </div>

        <div className="cart-drawer-body">
          {cart.length === 0 ? (
            <div className="cart-empty">
              <div className="cart-empty-icon">🛒</div>
              <div>Кошик порожній</div>
            </div>
          ) : (
            cart.map((item) => (
              <div key={item.id} className="cart-item">
                <SafeImage
                  className="cart-item-img"
                  src={item.thumbnail_url}
                  alt={item.name}
                  sizes="52px"
                  loading="lazy"
                />

                <div className="cart-item-info">
                  <div className="cart-item-name">{item.name}</div>
                  <div className="cart-item-price">{formatPrice(item.price)} ₴</div>
                </div>

                <div className="cart-item-controls">
                  <button
                    type="button"
                    className="cart-qty-btn"
                    disabled={submitting}
                    {...bindSingleTap(() => onUpdateQty(item.id, -1), {
                      preventDefault: true,
                    })}
                  >−</button>
                  <span className="cart-qty-value">{item.qty}</span>
                  <button
                    type="button"
                    className="cart-qty-btn"
                    disabled={submitting}
                    {...bindSingleTap(() => onUpdateQty(item.id, 1), {
                      preventDefault: true,
                    })}
                  >+</button>
                </div>
              </div>
            ))
          )}
        </div>

        {cart.length > 0 && (
          <div className="cart-drawer-footer">
            <div className="cart-total-row">
              <span className="cart-total-label">Разом:</span>
              <span className="cart-total-value">{formatPrice(total)} ₴</span>
            </div>

            {error && (
              <div style={{
                color: '#ef4444', fontSize: 13, fontWeight: 600,
                marginBottom: 8, textAlign: 'center',
              }}>{error}</div>
            )}

            <button
              type="button"
              className="cart-submit-btn"
              disabled={submitting}
              {...bindSingleTap(handleSubmit, {
                preventDefault: true,
              })}
            >
              {submitting ? 'Надсилання…' : 'Оформити замовлення'}
            </button>
            <button
              type="button"
              className="cart-clear-drawer-btn"
              disabled={submitting}
              {...bindSingleTap(onClearCart, { preventDefault: true })}
            >
              Скинути кошик
            </button>
          </div>
        )}
      </div>
    </>
  );
}
