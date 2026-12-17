import React from 'react';

export function childrenToText(children) {
  if (children === null || children === undefined || typeof children === 'boolean') return '';
  if (typeof children === 'string' || typeof children === 'number') return String(children);
  if (Array.isArray(children)) return children.map(childrenToText).join('');
  if (React.isValidElement(children) && children.props)
    return childrenToText(children.props.children);
  return '';
}

export function slugify(text) {
  return (
    String(text)
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^\w\u4e00-\u9fa5-]/g, '')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || 'section'
  );
}

export function widgetStyle({ width, height, x, y, position }) {
  const style = {};
  if (width && width !== 'auto') style.width = width;
  if (height && height !== 'auto') style.height = height;
  if (position === 'absolute') {
    style.position = 'absolute';
    style.left = `${x}px`;
    style.top = `${y}px`;
  } else if (x || y) {
    style.transform = `translate(${x}px, ${y}px)`;
  }
  return style;
}

export function widgetClass(position) {
  return position === 'absolute' ? 'semantic-widget-absolute' : '';
}
