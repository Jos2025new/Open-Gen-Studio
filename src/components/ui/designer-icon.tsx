import { createElement, forwardRef } from 'react';
import { iconSizeVar, type IconProps, type LucideIcon } from './icon-core';

/**
 * Custom Designer icon: semicircular D-ruler (protractor) with straight base,
 * discrete marks, and a diagonal pencil crossing through the center.
 * Rendered directly in the 24x24 stroke style so it stays consistent across all icon sets.
 */
export const DesignerIcon: LucideIcon = forwardRef<SVGSVGElement, IconProps>(
  ({ size = 24, strokeWidth = 1.75, className, style, children: _c, absoluteStrokeWidth: _a, ...rest }, ref) => {
    const sizeVar = iconSizeVar(size);
    return createElement(
      'svg',
      {
        ref,
        xmlns: 'http://www.w3.org/2000/svg',
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: strokeWidth ?? 1.75,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        className: `lucide lucide-designer-icon ${className ?? ''}`.trim(),
        style: sizeVar ? { ...sizeVar, ...style } : style,
        'aria-hidden': true,
        ...rest,
      },
      createElement('path', { d: 'M3 19H21' }),
      createElement('path', { d: 'M3 19A9 9 0 0 1 21 19' }),
      createElement('path', { d: 'M11 19V17.2' }),
      createElement('path', { d: 'M14 19V16.8' }),
      createElement('path', { d: 'M17 19V17.2' }),
      createElement('path', { d: 'M17.8 3.6A1.7 1.7 0 0 1 20.2 6L7.8 18.4L4.5 20L5.6 16.2Z' }),
    );
  },
);
DesignerIcon.displayName = 'DesignerIcon';
