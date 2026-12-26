import type { ShapeKind } from './shapes';

export type Point = { x: number; y: number };

export type RecognizedShape =
  | { kind: 'ellipse'; shapeKind: 'circle' | 'ellipse'; x: number; y: number; w: number; h: number }
  | { kind: 'shape'; shapeKind: ShapeKind; x: number; y: number; w: number; h: number }
  | { kind: 'diamond'; shapeKind: 'diamond'; x: number; y: number; w: number; h: number }
  | { kind: 'line'; x: number; y: number; w: number; h: number; p1: Point; p2: Point };

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function pathLength(pts: Point[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i += 1) {
    len += dist(pts[i - 1], pts[i]);
  }
  return len;
}

function bounds(pts: Point[]) {
  let minX = pts[0].x, maxX = pts[0].x, minY = pts[0].y, maxY = pts[0].y;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, maxX, minY, maxY, w: maxX - minX, h: maxY - minY };
}

function resample(pts: Point[], n = 32): Point[] {
  const total = pathLength(pts);
  if (total === 0) return pts.slice(0, 1);
  const step = total / (n - 1);
  const out: Point[] = [{ ...pts[0] }];
  let acc = 0;
  let i = 1;
  const copy = pts.map((p) => ({ ...p }));
  while (i < copy.length) {
    const d = dist(copy[i - 1], copy[i]);
    if (acc + d >= step) {
      const t = (step - acc) / d;
      const q = {
        x: copy[i - 1].x + t * (copy[i].x - copy[i - 1].x),
        y: copy[i - 1].y + t * (copy[i].y - copy[i - 1].y),
      };
      out.push(q);
      copy.splice(i, 0, q);
      acc = 0;
    } else {
      acc += d;
    }
    i += 1;
  }
  while (out.length < n) out.push({ ...pts[pts.length - 1] });
  return out.slice(0, n);
}

function perpDist(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return dist(p, a);
  return Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len;
}

function rdp(pts: Point[], eps: number): Point[] {
  if (pts.length <= 2) return pts;
  let maxD = 0;
  let idx = 0;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const d = perpDist(pts[i], pts[0], pts[pts.length - 1]);
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD > eps) {
    const left = rdp(pts.slice(0, idx + 1), eps);
    const right = rdp(pts.slice(idx), eps);
    return [...left.slice(0, -1), ...right];
  }
  return [pts[0], pts[pts.length - 1]];
}

/**
 * Geometric recognizer for freehand pen strokes.
 * Snaps to straight line, circle/ellipse, diamond, rectangle/square,
 * triangle, pentagon, hexagon, heptagon, octagon, or star.
 */
export function recognizeShape(points: Point[]): RecognizedShape | null {
  if (!points || points.length < 5) return null;
  const totalLen = pathLength(points);
  if (totalLen < 40) return null;

  const b = bounds(points);
  const diag = Math.hypot(b.w, b.h);
  const startEnd = dist(points[0], points[points.length - 1]);

  if (startEnd / totalLen > 0.89 && diag > 36) {
    const p1 = { x: Math.round(points[0].x), y: Math.round(points[0].y) };
    const p2 = { x: Math.round(points[points.length - 1].x), y: Math.round(points[points.length - 1].y) };
    return {
      kind: 'line',
      x: Math.round(b.minX),
      y: Math.round(b.minY),
      w: Math.max(20, Math.round(b.w)),
      h: Math.max(20, Math.round(b.h)),
      p1,
      p2,
    };
  }

  const isClosed = startEnd < Math.max(46, diag * 0.3);
  if (!isClosed || b.w < 28 || b.h < 28) return null;

  const cx = b.minX + b.w / 2;
  const cy = b.minY + b.h / 2;
  const rx = b.w / 2;
  const ry = b.h / 2;
  const aspect = b.w / Math.max(1, b.h);

  const pts = resample(points, 48);
  let ellipseErr = 0;
  let diamondCount = 0;
  let rectEdgeCount = 0;
  const radii: number[] = [];

  for (const p of pts) {
    const nx = (p.x - cx) / rx;
    const ny = (p.y - cy) / ry;
    const r = Math.hypot(nx, ny);
    radii.push(r);
    ellipseErr += Math.abs(r - 1);
    if (Math.abs(Math.abs(nx) + Math.abs(ny) - 1) < 0.22) diamondCount += 1;
    if (Math.abs(Math.max(Math.abs(nx), Math.abs(ny)) - 1) < 0.2) rectEdgeCount += 1;
  }

  const avgEllipseErr = ellipseErr / pts.length;
  const diamondScore = diamondCount / pts.length;
  const rectScore = rectEdgeCount / pts.length;

  // Star detection: alternating radial peaks and valleys (5+ spikes)
  let rMin = Infinity;
  let rMax = 0;
  for (const r of radii) {
    if (r < rMin) rMin = r;
    if (r > rMax) rMax = r;
  }
  if (rMax > rMin * 1.65) {
    let peaks = 0;
    for (let i = 0; i < radii.length; i += 1) {
      const prev = radii[(i - 2 + radii.length) % radii.length];
      const curr = radii[i];
      const next = radii[(i + 2) % radii.length];
      if (curr > prev && curr > next && curr > rMin + (rMax - rMin) * 0.55) {
        peaks += 1;
      }
    }
    if (peaks >= 4 && peaks <= 12) {
      return {
        kind: 'shape',
        shapeKind: peaks >= 7 ? 'burst' : 'star',
        x: Math.round(b.minX),
        y: Math.round(b.minY),
        w: Math.round(b.w),
        h: Math.round(b.h),
      };
    }
  }

  // Smooth closed circle / ellipse
  if (avgEllipseErr < 0.13 && rectScore < 0.85) {
    const isCircle = aspect > 0.82 && aspect < 1.22;
    return {
      kind: 'ellipse',
      shapeKind: isCircle ? 'circle' : 'ellipse',
      x: Math.round(b.minX),
      y: Math.round(b.minY),
      w: Math.round(b.w),
      h: Math.round(b.h),
    };
  }

  // Corner count via RDP simplification for polygons
  const simplified = rdp(pts, Math.max(8, diag * 0.065));
  const corners =
    simplified.length > 2 && dist(simplified[0], simplified[simplified.length - 1]) < diag * 0.18
      ? simplified.length - 1
      : simplified.length;

  if (corners === 3) {
    return {
      kind: 'shape',
      shapeKind: 'triangle',
      x: Math.round(b.minX),
      y: Math.round(b.minY),
      w: Math.round(b.w),
      h: Math.round(b.h),
    };
  }

  if (diamondScore > 0.78 && diamondScore > rectScore) {
    return {
      kind: 'diamond',
      shapeKind: 'diamond',
      x: Math.round(b.minX),
      y: Math.round(b.minY),
      w: Math.round(b.w),
      h: Math.round(b.h),
    };
  }

  if (rectScore > 0.72) {
    const isSquare = aspect > 0.85 && aspect < 1.18;
    return {
      kind: 'shape',
      shapeKind: isSquare ? 'square' : 'rect',
      x: Math.round(b.minX),
      y: Math.round(b.minY),
      w: Math.round(b.w),
      h: Math.round(b.h),
    };
  }

  if (corners === 5) {
    return { kind: 'shape', shapeKind: 'pentagon', x: Math.round(b.minX), y: Math.round(b.minY), w: Math.round(b.w), h: Math.round(b.h) };
  }
  if (corners === 6) {
    return { kind: 'shape', shapeKind: 'hexagon', x: Math.round(b.minX), y: Math.round(b.minY), w: Math.round(b.w), h: Math.round(b.h) };
  }
  if (corners === 7) {
    return { kind: 'shape', shapeKind: 'heptagon', x: Math.round(b.minX), y: Math.round(b.minY), w: Math.round(b.w), h: Math.round(b.h) };
  }
  if (corners === 8) {
    return { kind: 'shape', shapeKind: 'octagon', x: Math.round(b.minX), y: Math.round(b.minY), w: Math.round(b.w), h: Math.round(b.h) };
  }

  return null;
}

// =========================================================================
// Multi-stroke A–Z / 0–9 glyph matcher (28×28 offscreen bitmap cosine similarity)
// Stroke-order independent, stroke-count independent, 100% offline.
// =========================================================================

const GRID = 28;
const CHAR_SET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

type GlyphVector = { char: string; vec: Float32Array; norm: number };
let cachedGlyphs: GlyphVector[] | null = null;

function blurAndNorm(alpha: Uint8ClampedArray): { vec: Float32Array; norm: number } {
  const vec = new Float32Array(GRID * GRID);
  // Light 3×3 box blur absorbs hand/mouse wobble dramatically.
  for (let y = 0; y < GRID; y += 1) {
    for (let x = 0; x < GRID; x += 1) {
      let sum = 0;
      let count = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= GRID) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          if (nx < 0 || nx >= GRID) continue;
          const weight = dx === 0 && dy === 0 ? 3 : 1;
          sum += alpha[(ny * GRID + nx) * 4 + 3] * weight;
          count += weight;
        }
      }
      vec[y * GRID + x] = sum / (count * 255);
    }
  }
  let sq = 0;
  for (let i = 0; i < vec.length; i += 1) sq += vec[i] * vec[i];
  return { vec, norm: Math.sqrt(sq) || 1 };
}

function getGlyphVectors(): GlyphVector[] {
  if (cachedGlyphs) return cachedGlyphs;
  if (typeof document === 'undefined') return [];

  const canvas = document.createElement('canvas');
  canvas.width = GRID;
  canvas.height = GRID;
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];

  const list: GlyphVector[] = [];
  for (const ch of CHAR_SET) {
    ctx.clearRect(0, 0, GRID, GRID);
    ctx.fillStyle = '#000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 22px system-ui, -apple-system, "Segoe UI", Arial, sans-serif';
    ctx.fillText(ch, GRID / 2, GRID / 2 + 1);
    const img = ctx.getImageData(0, 0, GRID, GRID);
    const { vec, norm } = blurAndNorm(img.data);
    list.push({ char: ch, vec, norm });
  }
  cachedGlyphs = list;
  return list;
}

/**
 * Recognizes one or more strokes belonging to a single handwritten character (A–Z, 0–9).
 */
export function recognizeStrokesAsChar(strokes: Point[][]): { char: string; confidence: number } | null {
  if (typeof document === 'undefined') return null;
  const allPts = strokes.flat();
  if (allPts.length < 3) return null;

  const b = bounds(allPts);
  const w = Math.max(1, b.w);
  const h = Math.max(1, b.h);
  const maxDim = Math.max(w, h);

  // Ignore tiny dots and large drawings/lines/shapes (single letters are compact).
  if (maxDim < 18 || maxDim > 160) return null;

  // Reject single straight horizontal or diagonal lines so they never become random letters.
  if (strokes.length === 1) {
    const pts = strokes[0];
    const totalLen = pathLength(pts);
    const startEnd = dist(pts[0], pts[pts.length - 1]);
    const isStraight = totalLen > 18 && startEnd / totalLen > 0.9;
    if (isStraight) {
      // Only a compact, near-vertical stroke counts as 'I'.
      if (w < h * 0.22 && h >= 22 && h <= 110) {
        return { char: 'I', confidence: 0.9 };
      }
      return null;
    }
  }

  // Reject shapes that are too wide/flat to be a single character.
  if (w > h * 1.9 && h > 16) return null;

  const canvas = document.createElement('canvas');
  canvas.width = GRID;
  canvas.height = GRID;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const pad = 4;
  const avail = GRID - pad * 2;
  const scale = Math.min(avail / w, avail / h);
  const ox = (GRID - w * scale) / 2 - b.minX * scale;
  const oy = (GRID - h * scale) / 2 - b.minY * scale;

  ctx.clearRect(0, 0, GRID, GRID);
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const pts of strokes) {
    if (pts.length === 0) continue;
    ctx.beginPath();
    ctx.moveTo(pts[0].x * scale + ox, pts[0].y * scale + oy);
    if (pts.length === 1) {
      ctx.lineTo(pts[0].x * scale + ox + 0.5, pts[0].y * scale + oy + 0.5);
    } else {
      for (let i = 1; i < pts.length; i += 1) {
        ctx.lineTo(pts[i].x * scale + ox, pts[i].y * scale + oy);
      }
    }
    ctx.stroke();
  }

  const img = ctx.getImageData(0, 0, GRID, GRID);
  const sample = blurAndNorm(img.data);
  const glyphs = getGlyphVectors();

  let bestChar = '';
  let bestScore = -1;
  let secondScore = -1;

  for (const g of glyphs) {
    let dot = 0;
    for (let i = 0; i < sample.vec.length; i += 1) {
      dot += sample.vec[i] * g.vec[i];
    }
    const sim = dot / (sample.norm * g.norm);
    if (sim > bestScore) {
      secondScore = bestScore;
      bestScore = sim;
      bestChar = g.char;
    } else if (sim > secondScore) {
      secondScore = sim;
    }
  }

  // Require strong similarity and avoid ambiguous low-confidence guesses.
  if (bestChar && bestScore >= 0.58 && bestScore - secondScore >= 0.025) {
    return { char: bestChar, confidence: Number(bestScore.toFixed(2)) };
  }
  return null;
}

/** Back-compat single-stroke helper */
export function recognizeCharacter(points: Point[]): { char: string; confidence: number } | null {
  return recognizeStrokesAsChar([points]);
}
