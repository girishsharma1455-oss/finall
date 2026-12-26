import React from 'react';

export type ShapeCategory = 'basic' | 'flowchart' | 'polygons' | 'special' | '3d';

export type ShapeKind =
  // Basic primitives
  | 'rect'
  | 'rounded_rect'
  | 'square'
  | 'circle'
  | 'ellipse'
  | 'pill'
  | 'callout'
  | 'cloud'
  | 'badge'
  // Flowchart & process
  | 'terminator'
  | 'diamond'
  | 'parallelogram'
  | 'cylinder'
  | 'document'
  | 'subroutine'
  | 'delay'
  | 'trapezoid'
  | 'offpage'
  // 2D Polygons
  | 'triangle'
  | 'right_triangle'
  | 'pentagon'
  | 'hexagon'
  | 'heptagon'
  | 'octagon'
  | 'nonagon'
  | 'decagon'
  | 'dodecagon'
  | 'kite'
  // Special & curved
  | 'star'
  | 'burst'
  | 'heart'
  | 'cross'
  | 'chevron'
  | 'ribbon'
  | 'crescent'
  | 'semicircle'
  | 'annulus'
  | 'spiral'
  // 3D Solids
  | 'cube'
  | 'cuboid'
  | 'prism_tri'
  | 'pyramid'
  | 'sphere'
  | 'cone'
  | 'torus';

export type ShapeDefinition = {
  kind: ShapeKind;
  label: string;
  category: ShapeCategory;
  defaultW: number;
  defaultH: number;
  nodeType: 'shape' | 'ellipse' | 'diamond';
};

export const SHAPE_CATEGORIES: { key: ShapeCategory; label: string }[] = [
  { key: 'basic', label: 'Basic' },
  { key: 'flowchart', label: 'Flow' },
  { key: 'polygons', label: 'Polygons' },
  { key: 'special', label: 'Special' },
  { key: '3d', label: '3D' },
];

export const SHAPE_CATALOG: ShapeDefinition[] = [
  // Basic
  { kind: 'rect', label: 'Rectangle', category: 'basic', defaultW: 160, defaultH: 100, nodeType: 'shape' },
  { kind: 'rounded_rect', label: 'Rounded Rect', category: 'basic', defaultW: 160, defaultH: 100, nodeType: 'shape' },
  { kind: 'square', label: 'Square', category: 'basic', defaultW: 120, defaultH: 120, nodeType: 'shape' },
  { kind: 'circle', label: 'Circle', category: 'basic', defaultW: 120, defaultH: 120, nodeType: 'ellipse' },
  { kind: 'ellipse', label: 'Ellipse', category: 'basic', defaultW: 160, defaultH: 100, nodeType: 'ellipse' },
  { kind: 'pill', label: 'Pill / Stadium', category: 'basic', defaultW: 170, defaultH: 70, nodeType: 'shape' },
  { kind: 'callout', label: 'Callout', category: 'basic', defaultW: 180, defaultH: 110, nodeType: 'shape' },
  { kind: 'cloud', label: 'Thought Cloud', category: 'basic', defaultW: 180, defaultH: 115, nodeType: 'shape' },
  { kind: 'badge', label: 'Tag / Badge', category: 'basic', defaultW: 140, defaultH: 60, nodeType: 'shape' },
  // Flowchart
  { kind: 'terminator', label: 'Terminator', category: 'flowchart', defaultW: 160, defaultH: 72, nodeType: 'shape' },
  { kind: 'diamond', label: 'Decision', category: 'flowchart', defaultW: 140, defaultH: 120, nodeType: 'diamond' },
  { kind: 'parallelogram', label: 'Input / Output', category: 'flowchart', defaultW: 170, defaultH: 96, nodeType: 'shape' },
  { kind: 'cylinder', label: 'Database', category: 'flowchart', defaultW: 120, defaultH: 130, nodeType: 'shape' },
  { kind: 'document', label: 'Document', category: 'flowchart', defaultW: 160, defaultH: 110, nodeType: 'shape' },
  { kind: 'subroutine', label: 'Subroutine', category: 'flowchart', defaultW: 160, defaultH: 96, nodeType: 'shape' },
  { kind: 'delay', label: 'Delay', category: 'flowchart', defaultW: 150, defaultH: 90, nodeType: 'shape' },
  { kind: 'trapezoid', label: 'Trapezoid', category: 'flowchart', defaultW: 165, defaultH: 96, nodeType: 'shape' },
  { kind: 'offpage', label: 'Off-Page', category: 'flowchart', defaultW: 110, defaultH: 115, nodeType: 'shape' },
  // Polygons
  { kind: 'triangle', label: 'Triangle', category: 'polygons', defaultW: 130, defaultH: 115, nodeType: 'shape' },
  { kind: 'right_triangle', label: 'Right Triangle', category: 'polygons', defaultW: 130, defaultH: 115, nodeType: 'shape' },
  { kind: 'pentagon', label: 'Pentagon', category: 'polygons', defaultW: 125, defaultH: 120, nodeType: 'shape' },
  { kind: 'hexagon', label: 'Hexagon', category: 'polygons', defaultW: 135, defaultH: 118, nodeType: 'shape' },
  { kind: 'heptagon', label: 'Heptagon', category: 'polygons', defaultW: 125, defaultH: 125, nodeType: 'shape' },
  { kind: 'octagon', label: 'Octagon', category: 'polygons', defaultW: 125, defaultH: 125, nodeType: 'shape' },
  { kind: 'nonagon', label: 'Nonagon', category: 'polygons', defaultW: 125, defaultH: 125, nodeType: 'shape' },
  { kind: 'decagon', label: 'Decagon', category: 'polygons', defaultW: 125, defaultH: 125, nodeType: 'shape' },
  { kind: 'dodecagon', label: 'Dodecagon', category: 'polygons', defaultW: 125, defaultH: 125, nodeType: 'shape' },
  { kind: 'kite', label: 'Kite', category: 'polygons', defaultW: 115, defaultH: 135, nodeType: 'shape' },
  // Special
  { kind: 'star', label: 'Star', category: 'special', defaultW: 130, defaultH: 130, nodeType: 'shape' },
  { kind: 'burst', label: 'Burst', category: 'special', defaultW: 135, defaultH: 135, nodeType: 'shape' },
  { kind: 'heart', label: 'Heart', category: 'special', defaultW: 130, defaultH: 120, nodeType: 'shape' },
  { kind: 'cross', label: 'Cross / Plus', category: 'special', defaultW: 120, defaultH: 120, nodeType: 'shape' },
  { kind: 'chevron', label: 'Chevron', category: 'special', defaultW: 165, defaultH: 90, nodeType: 'shape' },
  { kind: 'ribbon', label: 'Ribbon', category: 'special', defaultW: 180, defaultH: 76, nodeType: 'shape' },
  { kind: 'crescent', label: 'Crescent', category: 'special', defaultW: 120, defaultH: 120, nodeType: 'shape' },
  { kind: 'semicircle', label: 'Semicircle', category: 'special', defaultW: 150, defaultH: 90, nodeType: 'shape' },
  { kind: 'annulus', label: 'Ring', category: 'special', defaultW: 125, defaultH: 125, nodeType: 'shape' },
  { kind: 'spiral', label: 'Spiral', category: 'special', defaultW: 125, defaultH: 125, nodeType: 'shape' },
  // 3D Solids
  { kind: 'cube', label: 'Cube', category: '3d', defaultW: 130, defaultH: 130, nodeType: 'shape' },
  { kind: 'cuboid', label: 'Cuboid', category: '3d', defaultW: 165, defaultH: 115, nodeType: 'shape' },
  { kind: 'prism_tri', label: 'Triangular Prism', category: '3d', defaultW: 150, defaultH: 120, nodeType: 'shape' },
  { kind: 'pyramid', label: 'Pyramid', category: '3d', defaultW: 135, defaultH: 130, nodeType: 'shape' },
  { kind: 'sphere', label: 'Sphere', category: '3d', defaultW: 125, defaultH: 125, nodeType: 'shape' },
  { kind: 'cone', label: 'Cone', category: '3d', defaultW: 125, defaultH: 135, nodeType: 'shape' },
  { kind: 'torus', label: 'Torus', category: '3d', defaultW: 150, defaultH: 110, nodeType: 'shape' },
];

export const SHAPE_MAP = new Map<ShapeKind, ShapeDefinition>(
  SHAPE_CATALOG.map((s) => [s.kind, s])
);

function regularPolygonPoints(sides: number, cx = 50, cy = 50, r = 44, startDeg = -90): string {
  const pts: string[] = [];
  for (let i = 0; i < sides; i += 1) {
    const rad = ((startDeg + (360 / sides) * i) * Math.PI) / 180;
    pts.push(`${(cx + r * Math.cos(rad)).toFixed(1)},${(cy + r * Math.sin(rad)).toFixed(1)}`);
  }
  return pts.join(' ');
}

function starPoints(spikes: number, outerR = 45, innerR = 20, cx = 50, cy = 50): string {
  const pts: string[] = [];
  for (let i = 0; i < spikes * 2; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR;
    const rad = ((-90 + (180 / spikes) * i) * Math.PI) / 180;
    pts.push(`${(cx + r * Math.cos(rad)).toFixed(1)},${(cy + r * Math.sin(rad)).toFixed(1)}`);
  }
  return pts.join(' ');
}

export function renderShapeSvgContent(
  kind: ShapeKind,
  stroke: string,
  fill: string,
  strokeWidth = 2.5,
  dash?: string
): React.ReactNode {
  const p = { fill, stroke, strokeWidth, strokeDasharray: dash, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
  const f = fill === 'transparent' ? 'none' : fill;

  switch (kind) {
    case 'rect':
    case 'square':
      return <rect x="5" y="5" width="90" height="90" rx="2" {...p} fill={f} />;
    case 'rounded_rect':
      return <rect x="5" y="5" width="90" height="90" rx="16" {...p} fill={f} />;
    case 'circle':
    case 'ellipse':
      return <ellipse cx="50" cy="50" rx="45" ry="45" {...p} fill={f} />;
    case 'pill':
    case 'terminator':
      return <rect x="5" y="16" width="90" height="68" rx="34" {...p} fill={f} />;
    case 'diamond':
      return <polygon points="50,4 96,50 50,96 4,50" {...p} fill={f} />;
    case 'triangle':
      return <polygon points="50,6 95,92 5,92" {...p} fill={f} />;
    case 'right_triangle':
      return <polygon points="10,10 10,92 92,92" {...p} fill={f} />;
    case 'parallelogram':
      return <polygon points="22,12 96,12 78,88 4,88" {...p} fill={f} />;
    case 'trapezoid':
      return <polygon points="22,14 78,14 96,86 4,86" {...p} fill={f} />;
    case 'kite':
      return <polygon points="50,4 88,36 50,96 12,36" {...p} fill={f} />;
    case 'pentagon':
      return <polygon points={regularPolygonPoints(5)} {...p} fill={f} />;
    case 'hexagon':
      return <polygon points={regularPolygonPoints(6, 50, 50, 45, 0)} {...p} fill={f} />;
    case 'heptagon':
      return <polygon points={regularPolygonPoints(7)} {...p} fill={f} />;
    case 'octagon':
      return <polygon points={regularPolygonPoints(8, 50, 50, 44, -22.5)} {...p} fill={f} />;
    case 'nonagon':
      return <polygon points={regularPolygonPoints(9)} {...p} fill={f} />;
    case 'decagon':
      return <polygon points={regularPolygonPoints(10)} {...p} fill={f} />;
    case 'dodecagon':
      return <polygon points={regularPolygonPoints(12)} {...p} fill={f} />;
    case 'star':
      return <polygon points={starPoints(5, 45, 20)} {...p} fill={f} />;
    case 'burst':
      return <polygon points={starPoints(10, 46, 30)} {...p} fill={f} />;
    case 'cross':
      return <polygon points="36,6 64,6 64,36 94,36 94,64 64,64 64,94 36,94 36,64 6,64 6,36 36,36" {...p} fill={f} />;
    case 'chevron':
      return <polygon points="6,16 74,16 94,50 74,84 6,84 26,50" {...p} fill={f} />;
    case 'ribbon':
      return <path d="M 8 24 L 92 24 L 82 50 L 92 76 L 8 76 L 18 50 Z" {...p} fill={f} />;
    case 'badge':
      return <path d="M 8 22 L 74 22 L 94 50 L 74 78 L 8 78 Z" {...p} fill={f} />;
    case 'offpage':
      return <polygon points="10,8 90,8 90,62 50,94 10,62" {...p} fill={f} />;
    case 'callout':
      return <path d="M 8 12 H 92 V 68 H 42 L 22 90 V 68 H 8 Z" {...p} fill={f} />;
    case 'cloud':
      return (
        <path
          d="M 28 76 H 74 A 16 16 0 0 0 76 44 A 22 22 0 0 0 34 36 A 18 18 0 0 0 12 56 A 16 16 0 0 0 28 76 Z"
          {...p}
          fill={f}
        />
      );
    case 'heart':
      return (
        <path
          d="M 50 88 C 20 68, 6 48, 6 31 C 6 15, 22 6, 36 14 C 42 18, 47 23, 50 28 C 53 23, 58 18, 64 14 C 78 6, 94 15, 94 31 C 94 48, 80 68, 50 88 Z"
          {...p}
          fill={f}
        />
      );
    case 'cylinder':
      return (
        <>
          <path d="M 14 20 V 80 A 36 12 0 0 0 86 80 V 20" {...p} fill={f} />
          <ellipse cx="50" cy="20" rx="36" ry="12" {...p} fill={f} />
        </>
      );
    case 'document':
      return <path d="M 8 10 H 92 V 76 Q 71 62 50 76 Q 29 90 8 76 Z" {...p} fill={f} />;
    case 'subroutine':
      return (
        <>
          <rect x="6" y="10" width="88" height="80" rx="4" {...p} fill={f} />
          <line x1="20" y1="10" x2="20" y2="90" stroke={stroke} strokeWidth={strokeWidth} strokeDasharray={dash} />
          <line x1="80" y1="10" x2="80" y2="90" stroke={stroke} strokeWidth={strokeWidth} strokeDasharray={dash} />
        </>
      );
    case 'delay':
      return <path d="M 8 14 H 56 A 36 36 0 0 1 56 86 H 8 Z" {...p} fill={f} />;
    case 'crescent':
      return <path d="M 66 10 A 42 42 0 1 0 66 90 A 30 34 0 1 1 66 10 Z" {...p} fill={f} />;
    case 'semicircle':
      return <path d="M 8 76 A 42 42 0 0 1 92 76 Z" {...p} fill={f} />;
    case 'annulus':
      return (
        <>
          <circle cx="50" cy="50" r="44" {...p} fill={f} />
          <circle cx="50" cy="50" r="22" stroke={stroke} strokeWidth={strokeWidth} strokeDasharray={dash} fill="#0b0e17" />
        </>
      );
    case 'spiral':
      return (
        <path
          d="M 50 50 C 50 44, 58 44, 58 50 C 58 60, 40 62, 40 48 C 40 32, 68 30, 70 50 C 72 74, 30 78, 26 48 C 22 18, 78 12, 84 48 C 88 80, 32 92, 16 62"
          fill="none"
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />
      );
    case 'cube':
      return (
        <>
          <polygon points="50,6 90,28 90,72 50,94 10,72 10,28" {...p} fill={f} />
          <path d="M 10 28 L 50 50 L 90 28 M 50 50 V 94" fill="none" stroke={stroke} strokeWidth={strokeWidth} strokeDasharray={dash} />
        </>
      );
    case 'cuboid':
      return (
        <>
          <polygon points="8,30 34,12 92,12 92,70 66,88 8,88" {...p} fill={f} />
          <path d="M 8 30 H 66 V 88 M 66 30 L 92 12" fill="none" stroke={stroke} strokeWidth={strokeWidth} strokeDasharray={dash} />
        </>
      );
    case 'prism_tri':
      return (
        <>
          <polygon points="10,80 34,20 90,32 66,86" {...p} fill={f} />
          <path d="M 34 20 L 58 80 M 10 80 H 58 L 90 32" fill="none" stroke={stroke} strokeWidth={strokeWidth} strokeDasharray={dash} />
        </>
      );
    case 'pyramid':
      return (
        <>
          <polygon points="50,8 92,74 50,92 8,74" {...p} fill={f} />
          <path d="M 50 8 V 92" fill="none" stroke={stroke} strokeWidth={strokeWidth} strokeDasharray={dash} />
        </>
      );
    case 'sphere':
      return (
        <>
          <circle cx="50" cy="50" r="42" {...p} fill={f} />
          <ellipse cx="50" cy="50" rx="42" ry="15" fill="none" stroke={stroke} strokeWidth={strokeWidth * 0.75} strokeDasharray="5 4" />
          <ellipse cx="50" cy="50" rx="18" ry="42" fill="none" stroke={stroke} strokeWidth={strokeWidth * 0.6} strokeOpacity={0.55} />
        </>
      );
    case 'cone':
      return (
        <>
          <path d="M 50 8 L 88 78 A 38 14 0 0 1 12 78 Z" {...p} fill={f} />
          <ellipse cx="50" cy="78" rx="38" ry="14" fill="none" stroke={stroke} strokeWidth={strokeWidth * 0.85} />
        </>
      );
    case 'torus':
      return (
        <>
          <ellipse cx="50" cy="50" rx="44" ry="30" {...p} fill={f} />
          <path d="M 30 48 A 20 10 0 0 0 70 48" fill="none" stroke={stroke} strokeWidth={strokeWidth} />
          <path d="M 34 52 A 16 7 0 0 1 66 52" fill="none" stroke={stroke} strokeWidth={strokeWidth} />
        </>
      );
    default:
      return <rect x="5" y="5" width="90" height="90" rx="8" {...p} fill={f} />;
  }
}

export function ShapeIcon({ kind, size = 22 }: { kind: ShapeKind; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      {renderShapeSvgContent(kind, 'currentColor', 'rgba(139,92,246,0.12)', 5)}
    </svg>
  );
}
