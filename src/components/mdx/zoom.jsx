import React from 'react';
import { createPortal } from 'react-dom';

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 6;
// Module scope: only reads the ZOOM_* constants, so it is stable across renders
// and can be a useCallback dependency without re-creating the callback.
const clampScale = value => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, +value.toFixed(3)));

/**
 * Full-viewport zoom viewer shared by images and diagrams. Rendered through a
 * portal so it escapes the transformed/rotated ancestor surfaces (`position:
 * fixed` would otherwise be contained by them). Supports wheel zoom, drag to
 * pan, double-click to toggle 1x/2x, and Escape to close.
 */
export function ZoomOverlay({ title, caption, label, onClose, children, vector = false }) {
  const [scale, setScale] = React.useState(1);
  const [offset, setOffset] = React.useState({ x: 0, y: 0 });
  const [dragging, setDragging] = React.useState(false);
  const stageRef = React.useRef(null);
  const closeRef = React.useRef(null);
  const dragRef = React.useRef(null);
  const movedRef = React.useRef(false);
  const scaleRef = React.useRef(scale);
  scaleRef.current = scale;
  // A vector target (a rendered diagram) receives the zoom as a number and
  // resizes itself; only a raster target (an image) is scaled as a layer.
  const content = typeof children === 'function' ? children(scale) : children;

  const zoomBy = React.useCallback(delta => setScale(value => clampScale(value + delta)), []);
  const reset = React.useCallback(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, []);
  // Cursor-anchored zoom feels wrong at 1x; recentre whenever we return to it.
  const settle = value => {
    if (value <= 1) setOffset({ x: 0, y: 0 });
  };

  React.useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;
    // React binds `wheel` passively, so preventDefault needs a native listener.
    const onWheel = event => {
      event.preventDefault();
      const next = clampScale(scaleRef.current * Math.exp(-event.deltaY * 0.0015));
      setScale(next);
      settle(next);
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, []);

  React.useEffect(() => {
    const onKeyDown = event => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      } else if (event.key === '+' || event.key === '=') zoomBy(0.25);
      else if (event.key === '-' || event.key === '_') zoomBy(-0.25);
      else if (event.key === '0') reset();
    };
    window.addEventListener('keydown', onKeyDown, true);
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      document.body.style.overflow = overflow;
    };
  }, [onClose, zoomBy, reset]);

  const onPointerDown = event => {
    if (event.target.closest('button')) return;
    dragRef.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      ox: offset.x,
      oy: offset.y
    };
    movedRef.current = false;
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = event => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!movedRef.current && Math.hypot(dx, dy) < 6) return;
    movedRef.current = true;
    setOffset({ x: drag.ox + dx, y: drag.oy + dy });
  };

  const onPointerUp = event => {
    if (dragRef.current?.id === event.pointerId) {
      dragRef.current = null;
      setDragging(false);
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    }
  };

  return createPortal(
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- clicking the backdrop closes the overlay; keyboard users close with the ✕ button or Esc
    <div
      className="image-zoom-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`放大查看：${title}`}
      onClick={event => {
        if (event.target === event.currentTarget && !movedRef.current) onClose();
      }}
    >
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- pan/zoom stage driven by pointer; the toolbar buttons are the keyboard path */}
      <div
        ref={stageRef}
        className={`image-zoom-stage${dragging ? ' is-dragging' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() => {
          const next = scaleRef.current > 1 ? 1 : 2;
          setScale(next);
          settle(next);
        }}
        onClick={event => {
          if (movedRef.current) {
            event.stopPropagation();
            movedRef.current = false;
          }
        }}
      >
        <div
          className="image-zoom-target"
          style={
            vector
              ? { transform: `translate(${offset.x}px, ${offset.y}px)` }
              : { transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` }
          }
        >
          {content}
        </div>
      </div>
      {title && (
        <p className="image-zoom-caption">
          {label && <b>{label}</b>}
          {caption}
        </p>
      )}
      <div className="image-zoom-toolbar">
        <button type="button" onClick={() => zoomBy(-0.25)} aria-label="缩小" title="缩小（−）">
          −
        </button>
        <span aria-live="polite">{Math.round(scale * 100)}%</span>
        <button type="button" onClick={() => zoomBy(0.25)} aria-label="放大" title="放大（＋）">
          ＋
        </button>
        <button type="button" onClick={reset} aria-label="重置缩放" title="重置（0）">
          ↺
        </button>
        <button
          type="button"
          ref={closeRef}
          onClick={onClose}
          aria-label="关闭"
          title="关闭（Esc）"
        >
          ✕
        </button>
      </div>
    </div>,
    document.body
  );
}

export function ImageZoom({ src, alt, caption, label, onClose }) {
  const title = alt || caption || '图片';
  const imgRef = React.useRef(null);
  // An SVG authored without width/height has no intrinsic width, so `width:auto`
  // inside the shrink-to-fit stage resolves to 0 and the reader opens empty.
  // Such an image gets the viewer's width instead; a bitmap keeps its own.
  const sizeSizelessImage = () => {
    const img = imgRef.current;
    if (!img || !img.complete || !img.naturalWidth) return;
    if (img.getBoundingClientRect().width > 0) return;
    img.style.width = 'min(94vw, 1800px)';
  };
  return (
    <ZoomOverlay title={title} caption={caption || alt} label={label} onClose={onClose}>
      <img ref={imgRef} src={src} alt={alt || ''} draggable="false" onLoad={sizeSizelessImage} />
    </ZoomOverlay>
  );
}
