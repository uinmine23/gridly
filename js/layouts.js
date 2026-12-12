// Grid layouts. Each cell is [x, y, w, h] as fractions of one slide.

function grid(cols, rows) {
  const cells = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) cells.push([c / cols, r / rows, 1 / cols, 1 / rows]);
  return cells;
}

const T = 1 / 3;

export const LAYOUTS = [
  { id: 'full', name: 'Framed', cells: [[0, 0, 1, 1]] },
  { id: 'cols2', name: '2 columns', cells: grid(2, 1) },
  { id: 'rows2', name: '2 rows', cells: grid(1, 2) },
  { id: 'cols3', name: '3 columns', cells: grid(3, 1) },
  { id: 'rows3', name: '3 rows', cells: grid(1, 3) },
  { id: 'grid2x2', name: '2 × 2', cells: grid(2, 2) },
  { id: 'bigLeft', name: 'Big left', cells: [[0, 0, 0.5, 1], [0.5, 0, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]] },
  { id: 'bigRight', name: 'Big right', cells: [[0, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0, 0.5, 1]] },
  { id: 'bigTop', name: 'Big top', cells: [[0, 0, 1, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]] },
  { id: 'bigBottom', name: 'Big bottom', cells: [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 1, 0.5]] },
  { id: 'wideCenter', name: 'Wide center', cells: [[0, 0, 0.25, 1], [0.25, 0, 0.5, 1], [0.75, 0, 0.25, 1]] },
  { id: 'tallCenter', name: 'Tall center', cells: [[0, 0, 1, 0.25], [0, 0.25, 1, 0.5], [0, 0.75, 1, 0.25]] },
  { id: 'grid2x3', name: '2 × 3', cells: grid(2, 3) },
  { id: 'grid3x2', name: '3 × 2', cells: grid(3, 2) },
  { id: 'grid3x3', name: '3 × 3', cells: grid(3, 3) },
  {
    id: 'mosaic',
    name: 'Mosaic',
    cells: [
      [0, 0, 2 * T, 2 * T], [2 * T, 0, T, T], [2 * T, T, T, T],
      [0, 2 * T, T, T], [T, 2 * T, T, T], [2 * T, 2 * T, T, T],
    ],
  },
];

// Templates: designed arrangements (not tiled). Cell fractions are of the
// whole collage; they were drawn for a 4:5 slide. `deco` adds a paper card,
// a strip of tape or film holes; `style` sets the starting look.
const T0 = { gap: 0, inset: 0 };
const LINE = { gap: 0, inset: 0, borderWidth: 8, borderColor: '#111111' };
export const TEMPLATES = [
  { id: 't-single', name: 'Single', cells: [[0.06, 0.05, 0.88, 0.9]], style: T0 },
  { id: 't-offset', name: 'Offset pair', cells: [[0.1, 0.06, 0.48, 0.5], [0.42, 0.44, 0.48, 0.5]], style: T0 },
  { id: 't-pair', name: 'Pair', cells: [[0.08, 0.3, 0.42, 0.4], [0.5, 0.3, 0.42, 0.4]], style: T0 },
  { id: 't-rows', name: 'Two rows', cells: [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]], style: T0 },
  { id: 't-wide', name: 'Wide', cells: [[0.06, 0.28, 0.88, 0.44]], style: T0 },
  { id: 't-square', name: 'Square', cells: [[0.1, 0.18, 0.8, 0.64]], style: T0 },
  { id: 't-tall-line', name: 'Tall, outlined', cells: [[0.12, 0.07, 0.76, 0.86]], style: LINE },
  { id: 't-rows-line', name: 'Rows, outlined', cells: [[0.08, 0.06, 0.84, 0.44], [0.08, 0.5, 0.84, 0.44]], style: LINE },
  { id: 't-wide-line', name: 'Wide, outlined', cells: [[0.06, 0.28, 0.88, 0.44]], style: LINE },
  { id: 't-square-line', name: 'Square, outlined', cells: [[0.1, 0.18, 0.8, 0.64]], style: LINE },
  {
    id: 't-polaroid', name: 'Polaroid', cells: [[0.18, 0.15, 0.64, 0.55]],
    style: { gap: 0, inset: 0, fill: '#ffffff' },
    deco: { card: [0.12, 0.1, 0.76, 0.8], shadow: true, tape: true },
  },
  {
    id: 't-film', name: 'Film', cells: [[0.17, 0.07, 0.66, 0.4], [0.17, 0.53, 0.66, 0.4]],
    style: { gap: 0, inset: 0, fill: '#141414' },
    deco: { card: [0.06, 0.03, 0.88, 0.94], film: true },
  },
].map((t) => ({ ...t, kind: 'template' }));

// Templates designed for landscape slides (drawn for 16:9 / 3:2).
export const TEMPLATES_LAND = [
  { id: 'l-single', name: 'Single', cells: [[0.04, 0.06, 0.92, 0.88]], style: T0 },
  { id: 'l-pair', name: 'Pair', cells: [[0.05, 0.1, 0.45, 0.8], [0.5, 0.1, 0.45, 0.8]], style: T0 },
  { id: 'l-trio', name: 'Trio', cells: [[0.04, 0.12, 0.92 / 3, 0.76], [0.04 + 0.92 / 3, 0.12, 0.92 / 3, 0.76], [0.04 + 1.84 / 3, 0.12, 0.92 / 3, 0.76]], style: T0 },
  { id: 'l-offset', name: 'Offset pair', cells: [[0.06, 0.07, 0.5, 0.6], [0.44, 0.33, 0.5, 0.6]], style: T0 },
  { id: 'l-big-left', name: 'Big left', cells: [[0.04, 0.07, 0.58, 0.86], [0.62, 0.07, 0.34, 0.43], [0.62, 0.5, 0.34, 0.43]], style: T0 },
  { id: 'l-strip', name: 'Panorama strip', cells: [[0, 0.2, 1, 0.6]], style: T0 },
  { id: 'l-center', name: 'Center', cells: [[0.28, 0.08, 0.44, 0.84]], style: T0 },
  { id: 'l-wide-line', name: 'Wide, outlined', cells: [[0.06, 0.12, 0.88, 0.76]], style: LINE },
  { id: 'l-pair-line', name: 'Pair, outlined', cells: [[0.05, 0.1, 0.45, 0.8], [0.5, 0.1, 0.45, 0.8]], style: LINE },
  { id: 'l-trio-line', name: 'Trio, outlined', cells: [[0.04, 0.12, 0.92 / 3, 0.76], [0.04 + 0.92 / 3, 0.12, 0.92 / 3, 0.76], [0.04 + 1.84 / 3, 0.12, 0.92 / 3, 0.76]], style: LINE },
  {
    id: 'l-polaroid', name: 'Polaroid', cells: [[0.335, 0.11, 0.33, 0.6]],
    style: { gap: 0, inset: 0, fill: '#ffffff' },
    deco: { card: [0.3, 0.06, 0.4, 0.86], shadow: true, tape: true },
  },
  {
    id: 'l-film', name: 'Film', cells: [[0.07, 0.22, 0.27, 0.56], [0.365, 0.22, 0.27, 0.56], [0.66, 0.22, 0.27, 0.56]],
    style: { gap: 0, inset: 0, fill: '#141414' },
    deco: { card: [0.03, 0.08, 0.94, 0.84], film: true },
  },
].map((t) => ({ ...t, kind: 'template' }));

const byId = new Map([...LAYOUTS, ...TEMPLATES, ...TEMPLATES_LAND].map((l) => [l.id, l]));
export const getLayout = (id) => byId.get(id) || null;

// Cell rectangles of slide `si` in canvas units (strip coordinates).
export function cellRects(si, slide, W, H) {
  const L = slide.layoutId ? getLayout(slide.layoutId) : null;
  if (!L) return [];
  const g = slide.gap || 0;
  const e = 1e-6;
  return L.cells.map(([x, y, w, h]) => {
    const l = x < e ? g : g / 2;
    const r = x + w > 1 - e ? g : g / 2;
    const t = y < e ? g : g / 2;
    const b = y + h > 1 - e ? g : g / 2;
    return {
      x: si * W + x * W + l,
      y: y * H + t,
      w: Math.max(1, w * W - l - r),
      h: Math.max(1, h * H - t - b),
    };
  });
}
