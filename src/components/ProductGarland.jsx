import React from 'react';
import './ProductGarland.css';

// Each bulb specifies its horizontal position, drop, tilt, size and glass color.
const designs = [
  {
    name: 'multicolor',
    curves: 2,
    bulbs: [
      [7, 7, -26, 7, '#db375c'],
      [18, 12, -14, 8, '#ef9f26'],
      [30, 13, 4, 8, '#159a78'],
      [41, 10, 19, 7, '#497de2'],
      [50, 6, 0, 9, '#f6a62c'],
      [59, 10, -19, 7, '#9461cf'],
      [70, 13, -4, 8, '#dc466b'],
      [82, 12, 14, 8, '#13a88e'],
      [93, 7, 26, 7, '#e99c31'],
    ],
  },
  {
    name: 'gold',
    curves: 1,
    bulbs: [
      [9, 8, -24, 7, '#d98623'],
      [23, 12, -15, 8, '#efaa39'],
      [37, 15, -8, 7, '#e78b32'],
      [50, 16, 0, 9, '#eeb448'],
      [63, 15, 8, 7, '#e78b32'],
      [77, 12, 15, 8, '#efaa39'],
      [91, 8, 24, 7, '#d98623'],
    ],
  },
  {
    name: 'ice',
    curves: 1,
    bulbs: [
      [8, 9, -14, 7, '#4e8ce2'],
      [20, 12, -9, 8, '#43aec9'],
      [32, 13, 0, 7, '#a494f0'],
      [44, 13, 0, 9, '#6bb8e7'],
      [56, 12, 0, 7, '#3c80da'],
      [68, 10, 4, 9, '#5dc1d6'],
      [80, 8, 9, 8, '#8b7ee6'],
      [92, 5, 13, 7, '#4e8ce2'],
    ],
  },
  {
    name: 'red-gold',
    curves: 3,
    bulbs: [
      [7, 7, -24, 7, '#ca315b'],
      [17, 11, 0, 8, '#df8a24'],
      [27, 8, 18, 7, '#d53c60'],
      [39, 8, -16, 7, '#d53c60'],
      [50, 11, 0, 9, '#eea739'],
      [61, 8, 16, 7, '#d53c60'],
      [73, 8, -18, 7, '#d53c60'],
      [83, 11, 0, 8, '#df8a24'],
      [93, 7, 24, 7, '#ca315b'],
    ],
  },
];

export function ProductGarland({ position }) {
  const { name, curves, bulbs } = designs[position % designs.length];
  return (
    <span className={`product-garland product-garland--${name}`} aria-hidden="true">
      <span className="product-garland-wire" style={{ '--garland-curves': curves }}>
        {Array.from({ length: curves }, (_, index) => <span key={index} />)}
      </span>
      {bulbs.map(([offset, drop, tilt, size, color], index) => (
        <span
          key={offset}
          className="product-garland-bulb"
          style={{
            left: `${offset}%`,
            top: drop,
            '--bulb-angle': `${tilt}deg`,
            '--bulb-size': `${size}px`,
            '--bulb-color': color,
            '--bulb-delay': `${-index * 370}ms`,
          }}
        />
      ))}
    </span>
  );
}
