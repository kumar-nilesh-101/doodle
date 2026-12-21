/*
 * Components on the board, as the pointer sees them: a lone shape, or a group
 * of parts (a cylinder, a person…) treated as one. Each has four ports, the
 * middles of its sides, where an arrow can be pulled out.
 */
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';

export interface Unit {
  /** The element's id, or the group's for a component made of parts. */
  key: string;
  groupId: string | null;
  ids: string[];
  x: number;
  y: number;
  w: number;
  h: number;
  /** Where its name goes: the shape holding its label, or its main shape. */
  labelOf: string;
}

const SHAPES = new Set(['rectangle', 'ellipse', 'diamond']);

function bounds(e: ExcalidrawElement) {
  if ('points' in e && e.points.length) {
    const xs = e.points.map((p) => p[0]);
    const ys = e.points.map((p) => p[1]);
    return [e.x + Math.min(...xs), e.y + Math.min(...ys), e.x + Math.max(...xs), e.y + Math.max(...ys)];
  }
  return [e.x, e.y, e.x + e.width, e.y + e.height];
}

/** Every shape and component that arrows can connect, in drawing order (top-most last). Regions are left out. */
export function findUnits(elements: readonly ExcalidrawElement[]): Unit[] {
  const byKey = new Map<string, ExcalidrawElement[]>();
  for (const e of elements) {
    if (e.isDeleted) continue;
    if (e.type === 'text' && e.containerId) continue;
    const g = e.groupIds.at(-1);
    const key = g ?? e.id;
    if (!g && !SHAPES.has(e.type)) continue;
    byKey.set(key, [...(byKey.get(key) ?? []), e]);
  }
  const units: Unit[] = [];
  for (const [key, els] of byKey) {
    const shapes = els.filter((e) => SHAPES.has(e.type));
    if (!shapes.length || els.some((e) => e.customData?.boundary)) continue;
    let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity];
    // The faded copies behind a stacked component don't count: its ports sit on the front one.
    const solid = els.filter((e) => e.opacity === 100);
    for (const e of solid.length ? solid : els) {
      const [a, b, c, d] = bounds(e);
      [x1, y1, x2, y2] = [Math.min(x1, a), Math.min(y1, b), Math.max(x2, c), Math.max(y2, d)];
    }
    const holder = shapes.find((e) => e.boundElements?.some((b) => b.type === 'text')) ?? shapes.find((e) => e.strokeColor !== 'transparent') ?? shapes[0];
    units.push({
      key,
      groupId: els[0].groupIds.at(-1) ?? null,
      ids: els.map((e) => e.id),
      x: x1,
      y: y1,
      w: x2 - x1,
      h: y2 - y1,
      labelOf: holder.id,
    });
  }
  return units;
}

/** The smallest component under a point (with some slack around it, so its ports can be reached). */
export function unitAt(units: Unit[], x: number, y: number, slack: number) {
  let best: Unit | null = null;
  for (const u of units) {
    if (x < u.x - slack || x > u.x + u.w + slack || y < u.y - slack || y > u.y + u.h + slack) continue;
    if (!best || u.w * u.h <= best.w * best.h) best = u;
  }
  return best;
}

/** Top, right, bottom, left. */
export function portsOf(u: Unit): [number, number][] {
  return [
    [u.x + u.w / 2, u.y],
    [u.x + u.w, u.y + u.h / 2],
    [u.x + u.w / 2, u.y + u.h],
    [u.x, u.y + u.h / 2],
  ];
}

/** Which way each port faces: top, right, bottom, left. */
const OUT: [number, number][] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/** How far an arrow stops short of the shape it points at, as Excalidraw draws it. */
const GAP = 4;

/**
 * Attaches a just-drawn arrow's loose ends to the components they landed on.
 * Excalidraw only attaches an end dropped near a shape's outline; dropped
 * inside an unfilled shape, it stays loose. Such an end moves to the nearest
 * port, just outside the shape, and is bound there.
 * Returns the arrow's changes and the shapes that gain it, or null if nothing changes.
 */
export function snapArrow(arrow: ExcalidrawElement, elements: readonly ExcalidrawElement[], slack: number) {
  if (arrow.type !== 'arrow' || !('points' in arrow) || arrow.points.length < 2 || ('elbowed' in arrow && arrow.elbowed)) return null;
  const a = arrow as ExcalidrawElement & {
    points: readonly (readonly [number, number])[];
    startBinding: { elementId: string } | null;
    endBinding: { elementId: string } | null;
  };
  const units = findUnits(elements);
  const byId = new Map(elements.map((e) => [e.id, e]));
  const unitOf = (id: string | undefined) => units.find((u) => id && u.ids.includes(id));
  const pts = a.points.map(([x, y]) => [a.x + x, a.y + y] as [number, number]);
  const patch: Record<string, unknown> = {};
  const targets: string[] = [];

  for (const end of ['start', 'end'] as const) {
    const i = end === 'start' ? 0 : pts.length - 1;
    if ((end === 'start' ? a.startBinding : a.endBinding) || pts.length < 2) continue;
    const other = unitOf((end === 'start' ? a.endBinding : a.startBinding)?.elementId);
    const u = unitAt(units, pts[i][0], pts[i][1], slack);
    if (!u || u === other) continue;
    const ports = portsOf(u);
    let k = 0;
    ports.forEach(([px, py], j) => {
      if (Math.hypot(px - pts[i][0], py - pts[i][1]) < Math.hypot(ports[k][0] - pts[i][0], ports[k][1] - pts[i][1])) k = j;
    });
    // Bind to the part whose outline is nearest the port (a cylinder's rim for its top port…).
    const shapes = u.ids.map((id) => byId.get(id)!).filter((e) => e && ['rectangle', 'ellipse', 'diamond'].includes(e.type));
    const edge = (e: ExcalidrawElement) => {
      const [px, py] = ports[k];
      return Math.min(Math.abs(py - e.y), Math.abs(px - (e.x + e.width)), Math.abs(py - (e.y + e.height)), Math.abs(px - e.x));
    };
    const visible = shapes.filter((e) => e.strokeColor !== 'transparent');
    const pool = visible.length ? visible : shapes;
    const target = pool.reduce((best, e) => (edge(e) < edge(best) ? e : best), pool[0]);
    if (!target) continue;
    pts[i] = [ports[k][0] + OUT[k][0] * GAP, ports[k][1] + OUT[k][1] * GAP];
    patch[`${end}Binding`] = { elementId: target.id, focus: 0, gap: GAP };
    targets.push(target.id);
  }
  if (!targets.length) return null;
  const [x0, y0] = pts[0];
  const points = pts.map(([x, y]) => [x - x0, y - y0] as [number, number]);
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return {
    patch: { ...patch, x: x0, y: y0, points, width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) },
    targets,
  };
}
