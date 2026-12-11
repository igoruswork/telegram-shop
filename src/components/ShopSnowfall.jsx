import React from 'react';
import './ShopSnowfall.css';

export function ShopSnowfall() {
  return (
    <div className="shop-snow" aria-hidden="true">
      <span className="shop-snow-layer shop-snow-layer--far" />
      <span className="shop-snow-layer shop-snow-layer--middle" />
      <span className="shop-snow-layer shop-snow-layer--near" />
    </div>
  );
}
