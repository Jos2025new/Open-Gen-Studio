import { createElement, forwardRef, type ReactNode } from 'react';
import { iconSizeVar, type IconProps, type LucideIcon } from './icon-core';

/*
 * The five boolean icons (Union, Subtract, Intersect, Exclude, Divide) drawn once, in the app's stroke style
 * (24 grid, 2 stroke, round joins like Lucide), so they look the same in every icon set. They are plain components,
 * not makeIcon(): a set cannot swap them. The result of the operation is drawn solid, the rest of the two squares faint.
 */

const A = 'M3 3H15V15H3Z';
const B = 'M9 9H21V21H9Z';

function stroke(name: string, children: ReactNode): LucideIcon {
  const Icon = forwardRef<SVGSVGElement, IconProps>(({ size = 24, strokeWidth = 2, className, style, children: _c, absoluteStrokeWidth: _a, ...rest }, ref) => {
    const sizeVar = iconSizeVar(size);
    return createElement(
      'svg',
      {
        ref, xmlns: 'http://www.w3.org/2000/svg', width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth, strokeLinecap: 'round', strokeLinejoin: 'round', className: `bool-icon bool-${name} ${className ?? ''}`.trim(), style: sizeVar ? { ...sizeVar, ...style } : style, 'aria-hidden': true, ...rest,
      },
      children,
    );
  });
  Icon.displayName = `Bool${name}`;
  return Icon;
}

const solid = (d: string) => createElement('path', { d, key: d });
const faint = (d: string) => createElement('path', { d, key: `f${d}`, opacity: 0.4 });

export const BoolUnion = stroke('union', [solid('M3 3H15V9H21V21H9V15H3Z')]);
export const BoolSubtract = stroke('subtract', [solid('M3 3H15V9H9V15H3Z'), faint('M15 9H21V21H9V15')]);
export const BoolIntersect = stroke('intersect', [faint(A), faint(B), solid('M9 9H15V15H9Z')]);
export const BoolExclude = stroke('exclude', [solid('M3 3H15V9H21V21H9V15H3Z'), solid('M9 9H15V15H9Z')]);
export const BoolDivide = stroke('divide', [solid('M3 3H14V8H8V14H3Z'), solid('M21 21H10V16H16V10H21Z'), solid('M10 10H14V14H10Z')]);
