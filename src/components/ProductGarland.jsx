import React from 'react';
import './ProductGarland.css';

const variants = ['multicolor', 'gold', 'ice', 'red-gold'];

export const ProductGarland = React.memo(function ProductGarland({ position }) {
  const name = variants[position % variants.length];
  return <span className={`product-garland product-garland--${name}`} aria-hidden="true" />;
});
