import React, { useMemo, useState } from 'react';

function getStorageObjectFallback(src) {
  try {
    const url = new URL(src);
    const marker = '/storage/v1/render/image/public/';
    const index = url.pathname.indexOf(marker);

    if (index === -1) return '';

    const path = url.pathname.slice(index + marker.length);
    return `${url.origin}/storage/v1/object/public/${path}`;
  } catch {
    return '';
  }
}

function getResponsiveStorageSrcSet(src) {
  try {
    const url = new URL(src);
    if (!url.pathname.includes('/storage/v1/render/image/public/')) return undefined;

    return [160, 320, 480, 640, 960]
      .map((width) => {
        const candidate = new URL(url);
        candidate.searchParams.set('width', String(width));
        return `${candidate.toString()} ${width}w`;
      })
      .join(', ');
  } catch {
    return undefined;
  }
}

export const SafeImage = React.memo(function SafeImage(props) {
  return <ImageWithFallback key={props.src} {...props} />;
});

function ImageWithFallback({
  src,
  alt,
  className,
  placeholderClassName,
  placeholder = '📦',
  loading = 'lazy',
  decoding = 'async',
  fetchPriority,
  sizes,
  ...props
}) {
  const [fallbackSrc, setFallbackSrc] = useState(null);
  const srcSet = useMemo(() => src ? getResponsiveStorageSrcSet(src) : undefined, [src]);

  if (!src || fallbackSrc === '') {
    return (
      <div
        className={placeholderClassName || className}
        role="img"
        aria-label={alt || 'Зображення недоступне'}
        data-image-placeholder="true"
      >
        {placeholder}
      </div>
    );
  }

  const activeSrc = fallbackSrc || src;
  const responsiveSrcSet = fallbackSrc ? undefined : srcSet;

  return (
    <img
      className={className}
      alt={alt}
      loading={loading}
      decoding={decoding}
      fetchPriority={fetchPriority}
      sizes={responsiveSrcSet ? (sizes || '100vw') : undefined}
      srcSet={responsiveSrcSet}
      src={activeSrc}
      onError={() => setFallbackSrc(fallbackSrc ? '' : getStorageObjectFallback(src))}
      {...props}
    />
  );
}
