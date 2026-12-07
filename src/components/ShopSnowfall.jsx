import React from 'react';
import './ShopSnowfall.css';

function createSnowField(count, size) {
  return Array.from({ length: count }, () => {
    const x = (Math.random() * 100).toFixed(1);
    const y = (Math.random() * 100).toFixed(1);
    const radius = size * (0.75 + Math.random() * 0.5);
    const core = (radius * 0.55).toFixed(2);
    const edge = radius.toFixed(2);
    const fade = (radius + 0.55).toFixed(2);

    return `radial-gradient(circle at ${x}% ${y}%, #fff ${core}px, #92bfdaaa ${edge}px, transparent ${fade}px)`;
  }).join(', ');
}

const layers = [
  { name: 'far', backgroundImage: createSnowField(54, 1) },
  { name: 'middle', backgroundImage: createSnowField(40, 1.5) },
  { name: 'near', backgroundImage: createSnowField(24, 2) },
];

export function ShopSnowfall() {
  return (
    <div className="shop-snow" aria-hidden="true">
      {layers.map(({ name, backgroundImage }) => (
        <span key={name} className={`shop-snow-layer shop-snow-layer--${name}`} style={{ backgroundImage }} />
      ))}
    </div>
  );
}
