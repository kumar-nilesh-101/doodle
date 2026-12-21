import '@excalidraw/excalidraw/index.css';
import {
  CaptureUpdateAction,
  Excalidraw,
  FONT_FAMILY,
  hashElementsVersion,
  MainMenu,
  newElementWith,
  restoreElements,
  sceneCoordsToViewportCoords,
  serializeAsJSON,
  viewportCoordsToSceneCoords,
} from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { COMPONENTS, componentSize, INKS, placeComponent, SHOWN, type Component } from './board/components';
import Palette, { DRAG_TYPE } from './board/Palette';
import { findUnits, portsOf, snapArrow, unitAt, type Unit } from './board/ports';

declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string;
  }
}
// Fonts are served by this app (see vite.config.ts), so boards work offline.
window.EXCALIDRAW_ASSET_PATH = '/excalidraw-assets/';

/*
 * Colours. The board uses Excalidraw's dark theme, which shows the canvas
 * through `invert(93%) hue-rotate(180deg)`, as Tackboard does, so a board looks
 * the same in both. What's stored is in board/components.ts; the swatches show
 * how each looks on screen, as near the app's palette as the filter allows.
 */
const COLORS = (['ink', 'muted', 'amber', 'teal', 'blue', 'purple', 'coral'] as const).map((k) => ({
  name: k[0].toUpperCase() + k.slice(1),
  ink: INKS[k],
  shown: SHOWN[k],
}));
const INK = INKS.ink;

/** Clean strokes, round corners, the hand-drawn font, snapping. Applied every time a board opens. */
const DRAWING_DEFAULTS = {
  currentItemStrokeColor: INK,
  currentItemBackgroundColor: 'transparent',
  currentItemFillStyle: 'solid',
  currentItemStrokeWidth: 2,
  currentItemStrokeStyle: 'solid',
  currentItemRoughness: 0,
  currentItemRoundness: 'round',
  currentItemFontFamily: FONT_FAMILY.Excalifont,
  currentItemFontSize: 20,
  currentItemArrowType: 'round',
  currentItemStartArrowhead: null,
  currentItemEndArrowhead: 'arrow',
  objectsSnapModeEnabled: true,
  // The canvas is see-through: the dot grid underneath is the board's background.
  viewBackgroundColor: 'transparent',
} as const;

/** Grid spacing at 100%, matching the mockup. */
const DOT_GAP = 22;
/** How near (in screen pixels) the pointer must be to a port to pull an arrow from it. */
const PORT_REACH = 12;
const SHAPE_TOOLS = new Set(['rectangle', 'ellipse', 'diamond']);
const PALETTE_KEY = 'doodle.board.palette';
const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

type ToolType = 'selection' | 'rectangle' | 'ellipse' | 'arrow' | 'freedraw' | 'text' | 'eraser';

const icon = (path: ReactNode) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {path}
  </svg>
);

const TOOLS: { type: ToolType | 'database'; label: string; key: string; icon: ReactNode }[] = [
  { type: 'selection', label: 'Select', key: 'V', icon: icon(<path d="m4 3 7 17 2-7 7-2z" />) },
  { type: 'rectangle', label: 'Rectangle', key: 'R', icon: icon(<rect x="4" y="6" width="16" height="12" rx="2" />) },
  { type: 'ellipse', label: 'Ellipse', key: 'O', icon: icon(<ellipse cx="12" cy="12" rx="8" ry="6" />) },
  {
    type: 'database',
    label: 'Database',
    key: '',
    icon: icon(
      <>
        <ellipse cx="12" cy="6" rx="7" ry="3" />
        <path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6" />
      </>,
    ),
  },
  { type: 'arrow', label: 'Arrow', key: 'A', icon: icon(<path d="M5 19 19 5M10 5h9v9" />) },
  { type: 'freedraw', label: 'Pen', key: 'P', icon: icon(<path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z" />) },
  { type: 'text', label: 'Text', key: 'T', icon: icon(<path d="M5 6h14M12 6v13" />) },
  { type: 'eraser', label: 'Eraser', key: 'E', icon: icon(<path d="m8 20-4-4 10-10 6 6-8 8zM14 20h6" />) },
];

/** What the toolbar highlights: the tool in hand, and the colour and dash of the selection (or of what's drawn next). */
interface ToolbarState {
  tool: string;
  color: string;
  dashed: boolean;
}

function toolbarState(elements: readonly ExcalidrawElement[], appState: AppState): ToolbarState {
  let color: string = appState.currentItemStrokeColor;
  let dashed = appState.currentItemStrokeStyle !== 'solid';
  const selected = elements.filter((e) => appState.selectedElementIds[e.id] && e.strokeColor !== 'transparent');
  if (selected.length) {
    color = selected.every((e) => e.strokeColor === selected[0].strokeColor) ? selected[0].strokeColor : '';
    dashed = selected.every((e) => e.strokeStyle !== 'solid');
  }
  return { tool: appState.activeTool.type, color, dashed };
}

/** The selected elements and the text inside them: what a colour or dash change applies to. */
function selectionIds(elements: readonly ExcalidrawElement[], appState: AppState) {
  const ids = new Set(Object.keys(appState.selectedElementIds).filter((id) => appState.selectedElementIds[id]));
  for (const e of elements) if (ids.has(e.id)) for (const b of e.boundElements ?? []) if (b.type === 'text') ids.add(b.id);
  return ids;
}

/** Where a w×h box near (x, y) overlaps nothing: the spot itself, or the nearest of a widening ring around it. */
function freeSpot(units: Unit[], x: number, y: number, w: number, h: number): [number, number] {
  const pad = 32;
  const clear = (cx: number, cy: number) =>
    units.every((u) => cx + w + pad <= u.x || cx >= u.x + u.w + pad || cy + h + pad <= u.y || cy >= u.y + u.h + pad);
  for (let ring = 0; ring <= 4; ring++)
    for (let dy = -ring; dy <= ring; dy++)
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        const cx = x + dx * (w + pad);
        const cy = y + dy * (h + pad);
        if (clear(cx, cy)) return [cx, cy];
      }
  return [x, y];
}

/** Tips the board cycles through at its foot. */
const TIPS = [
  'Drag from a ● on a shape to connect it',
  'Click a selected shape to rename it',
  'Drawn a box? Just type its name',
  `${MAC ? '⌘' : 'Ctrl'}+→ adds a connected copy`,
  'Alt+drag copies a shape',
  'Drop an arrow on a shape and it attaches',
  'Dashed (toolbar) for async paths',
  'Search the components: kafka, s3, redis…',
];

/** The component under the pointer and its ports, in pixels from the board's corner; `hot` is the port in reach. */
interface Hover {
  key: string;
  ports: [number, number][];
  hot: number;
}

interface Props {
  /** A saved board (Excalidraw JSON), or null for a blank one. */
  initial: string | null;
  readOnly?: boolean;
  onChange?: (json: string) => void;
}

/**
 * An Excalidraw board with the app's look (dots, clean strokes, the app's
 * colours, its own toolbar) and a few things that make drawing systems quick:
 * a component library, ports to pull arrows from, and labels you type into
 * without picking a tool.
 */
export default function Whiteboard({ initial, readOnly, onChange }: Props) {
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState<ToolbarState>({ tool: 'selection', color: INK, dashed: false });
  const [paletteOpen, setPaletteOpen] = useState(() => !readOnly && localStorage.getItem(PALETTE_KEY) !== 'closed');
  const [hover, setHover] = useState<Hover | null>(null);

  const initialData = useMemo(() => {
    const blank = { appState: { ...DRAWING_DEFAULTS } };
    if (!initial) return blank;
    try {
      const d = JSON.parse(initial) as { elements?: unknown[]; appState?: Record<string, unknown>; files?: Record<string, unknown> };
      return {
        elements: d.elements ?? [],
        appState: { ...d.appState, ...DRAWING_DEFAULTS, collaborators: new Map() },
        files: d.files ?? {},
        scrollToContent: true,
      };
    } catch {
      return blank;
    }
  }, [initial]);

  // What's already saved, so loading the board (and selecting, zooming…) doesn't save again.
  const lastHash = useRef<number | null>(null);
  if (lastHash.current === null) {
    const els = (initialData as { elements?: unknown[] }).elements ?? [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    lastHash.current = hashElementsVersion(restoreElements(els as any, null));
  }

  /** Keeps the dots under the drawing as it pans and zooms. Spacing doubles when zoomed far out. */
  const moveDots = useCallback((scrollX: number, scrollY: number, zoom: number) => {
    const el = host.current;
    if (!el) return;
    let gap = DOT_GAP * zoom;
    while (gap < 11) gap *= 2;
    el.style.setProperty('--dot-gap', `${gap}px`);
    el.style.setProperty('--dot-x', `${(scrollX * zoom) % gap}px`);
    el.style.setProperty('--dot-y', `${(scrollY * zoom) % gap}px`);
  }, []);

  // The components on the board, worked out again only when the drawing changes.
  const unitsCache = useRef<{ of: readonly ExcalidrawElement[] | null; units: Unit[] }>({ of: null, units: [] });
  const units = () => {
    const els = api.current?.getSceneElements() ?? [];
    if (unitsCache.current.of !== els) unitsCache.current = { of: els, units: findUnits(els) };
    return unitsCache.current.units;
  };

  /**
   * Opens the text of an element for typing: a shape's label (made if it has
   * none) or a text. Excalidraw does this on Enter for the selected element.
   */
  const startEditing = useCallback((id: string, groupId: string | null, selectAll: boolean) => {
    const a = api.current;
    if (!a) return;
    a.updateScene({
      appState: { selectedElementIds: { [id]: true }, selectedGroupIds: {}, editingGroupId: groupId },
      captureUpdate: CaptureUpdateAction.EVENTUALLY,
    });
    requestAnimationFrame(() => {
      const root = host.current?.querySelector('.excalidraw-container');
      root?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
      if (!selectAll) return;
      // Select the placeholder name as soon as the editor shows, so typing replaces it;
      // never once typing has begun.
      const els = a.getSceneElements();
      const el = els.find((e) => e.id === id);
      const textId = el?.type === 'text' ? id : el?.boundElements?.find((b) => b.type === 'text')?.id;
      const original = (els.find((e) => e.id === textId) as { text?: string } | undefined)?.text;
      const select = (tries: number) => {
        const ta = host.current?.querySelector<HTMLTextAreaElement>('textarea.excalidraw-wysiwyg');
        if (ta) {
          if (original && ta.value === original) ta.select();
        } else if (tries) requestAnimationFrame(() => select(tries - 1));
      };
      select(10);
    });
  }, []);

  /** Adds a component, centred on a scene point (the middle of the view if none), and opens its name for typing. */
  const place = (c: Component, at?: { x: number; y: number }) => {
    const a = api.current;
    if (!a) return;
    const s = a.getAppState();
    const z = s.zoom.value;
    const [w, h] = componentSize(c);
    const centre = at ?? { x: -s.scrollX + s.width / 2 / z, y: -s.scrollY + s.height / 2 / z };
    let x = centre.x - w / 2;
    let y = centre.y - h / 2;
    // Added from the list, it goes in the nearest free spot around the middle, not on top of something.
    if (!at) [x, y] = freeSpot(units(), x, y, w, h);
    const existing = a.getSceneElementsIncludingDeleted();
    const step = existing.filter((e) => !e.isDeleted && e.customData?.doodle === 'step' && e.type === 'ellipse').length + 1;
    const placed = placeComponent(c, x, y, step);
    a.updateScene({
      elements: placed.behind ? [...placed.elements, ...existing] : [...existing, ...placed.elements],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    a.setActiveTool({ type: 'selection' });
    startEditing(placed.labelOf, placed.groupId, true);
  };

  const pickTool = (type: (typeof TOOLS)[number]['type']) => {
    const a = api.current;
    if (!a) return;
    if (type === 'database') place(COMPONENTS.get('database')!);
    else a.setActiveTool({ type });
  };

  /** Sets what's drawn next, and changes the selection to match. */
  const restyle = (patch: { strokeColor?: string; strokeStyle?: 'solid' | 'dashed' }) => {
    const a = api.current;
    if (!a) return;
    const s = a.getAppState();
    const elements = a.getSceneElementsIncludingDeleted();
    const ids = selectionIds(elements, s);
    a.updateScene({
      elements: elements.map((e) => {
        if (!ids.has(e.id) || e.isDeleted) return e;
        if (patch.strokeColor && e.strokeColor !== 'transparent') return newElementWith(e, { strokeColor: patch.strokeColor });
        if (patch.strokeStyle && e.type !== 'text') return newElementWith(e, { strokeStyle: patch.strokeStyle });
        return e;
      }),
      appState: {
        currentItemStrokeColor: patch.strokeColor ?? s.currentItemStrokeColor,
        currentItemStrokeStyle: patch.strokeStyle ?? s.currentItemStrokeStyle,
      },
      captureUpdate: ids.size ? CaptureUpdateAction.IMMEDIATELY : CaptureUpdateAction.EVENTUALLY,
    });
    setBar((b) => ({
      ...b,
      ...(patch.strokeColor ? { color: patch.strokeColor } : {}),
      ...(patch.strokeStyle ? { dashed: patch.strokeStyle === 'dashed' } : {}),
    }));
  };

  const togglePalette = (open: boolean) => {
    setPaletteOpen(open);
    localStorage.setItem(PALETTE_KEY, open ? 'open' : 'closed');
  };

  /* ── Ports: hovering near the middle of a component's side offers an arrow ──
     The arrow tool is picked while the pointer is on a port, so pressing there
     draws Excalidraw's own arrow, bound to the component at both ends. */
  const armed = useRef(false);
  const fromPort = useRef<{ x: number; y: number } | null>(null);
  const press = useRef<{ x: number; y: number; t: number; unit: Unit | null; wasSelected: boolean } | null>(null);
  const clickTimer = useRef<number | null>(null);

  const showHover = (next: Hover | null) =>
    setHover((h) => (h?.key === next?.key && h?.hot === next?.hot && JSON.stringify(h?.ports) === JSON.stringify(next?.ports) ? h : next));

  const onPointerMove = (e: PointerEvent) => {
    const a = api.current;
    const box = host.current?.getBoundingClientRect();
    if (!a || !box || readOnly) return;
    const s = a.getAppState();
    const drawingArrow = s.newElement?.type === 'arrow';
    if (s.editingTextElement || (e.buttons && !drawingArrow) || s.selectedElementsAreBeingDragged) return showHover(null);
    const tool = s.activeTool.type;
    if (!drawingArrow && tool !== 'selection' && !(tool === 'arrow' && armed.current)) return showHover(null);

    const z = s.zoom.value;
    const p = viewportCoordsToSceneCoords({ clientX: e.clientX, clientY: e.clientY }, s);
    const u = unitAt(units(), p.x, p.y, 18 / z);
    const ports = u ? portsOf(u) : [];
    // While an arrow is being drawn, the dots only show where it can land.
    const hot = drawingArrow ? -1 : ports.findIndex(([px, py]) => Math.hypot(px - p.x, py - p.y) * z < PORT_REACH);
    if (!drawingArrow) {
      if (hot >= 0 && !armed.current) {
        armed.current = true;
        a.setActiveTool({ type: 'arrow' });
      } else if (hot < 0 && armed.current) {
        armed.current = false;
        a.setActiveTool({ type: 'selection' });
      }
    }
    showHover(
      u
        ? {
            key: u.key,
            hot,
            ports: ports.map(([sx, sy]) => {
              const v = sceneCoordsToViewportCoords({ sceneX: sx, sceneY: sy }, s);
              return [v.x - box.left, v.y - box.top] as [number, number];
            }),
          }
        : null,
    );
  };

  const onPointerDown = (e: PointerEvent) => {
    if (clickTimer.current) window.clearTimeout(clickTimer.current);
    const a = api.current;
    if (!a || readOnly) return;
    if (armed.current) {
      fromPort.current = { x: e.clientX, y: e.clientY };
      return;
    }
    const s = a.getAppState();
    if (s.activeTool.type !== 'selection' || s.editingTextElement) return (press.current = null), undefined;
    const p = viewportCoordsToSceneCoords({ clientX: e.clientX, clientY: e.clientY }, s);
    const unit = unitAt(units(), p.x, p.y, 0);
    press.current = {
      x: e.clientX,
      y: e.clientY,
      t: Date.now(),
      unit,
      wasSelected: !!unit && unit.ids.some((id) => s.selectedElementIds[id]),
    };
  };

  const onPointerUp = (e: PointerEvent) => {
    const a = api.current;
    if (!a) return;
    if (fromPort.current) {
      const still = Math.hypot(e.clientX - fromPort.current.x, e.clientY - fromPort.current.y) < 4;
      fromPort.current = null;
      armed.current = false;
      // A click on a port (no drag) would leave a half-made arrow waiting for more points.
      if (still)
        requestAnimationFrame(() =>
          host.current?.querySelector('.excalidraw-container')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })),
        );
      showHover(null);
      return;
    }
    // A click on a component that was already selected opens its name for typing.
    const p = press.current;
    press.current = null;
    if (!p?.unit || !p.wasSelected || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 4 || Date.now() - p.t > 400) return;
    const unit = p.unit;
    // Wait a moment: a double-click is Excalidraw's, and does the same.
    clickTimer.current = window.setTimeout(() => {
      if (api.current?.getAppState().editingTextElement) return;
      startEditing(unit.labelOf, unit.groupId, false);
    }, 260);
  };

  /** A double-click on a component made of parts edits its name, rather than stepping into the group. */
  const onDoubleClick = (e: MouseEvent) => {
    if (clickTimer.current) window.clearTimeout(clickTimer.current);
    const a = api.current;
    if (!a || readOnly) return;
    const s = a.getAppState();
    if (s.activeTool.type !== 'selection' || s.editingTextElement) return;
    const p = viewportCoordsToSceneCoords({ clientX: e.clientX, clientY: e.clientY }, s);
    const unit = unitAt(units(), p.x, p.y, 0);
    if (!unit?.groupId) return;
    e.stopPropagation();
    e.preventDefault();
    startEditing(unit.labelOf, unit.groupId, false);
  };

  const onDragOver = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDrop = (e: DragEvent) => {
    const c = COMPONENTS.get(e.dataTransfer.getData(DRAG_TYPE));
    const a = api.current;
    if (!c || !a) return;
    e.preventDefault();
    e.stopPropagation();
    place(c, viewportCoordsToSceneCoords({ clientX: e.clientX, clientY: e.clientY }, a.getAppState()));
  };

  // After drawing a box, ellipse or diamond, type its name straight away.
  const shapeToolFrom = useRef<Set<string> | null>(null);
  const watchNewShapes = (elements: readonly ExcalidrawElement[], appState: AppState) => {
    const tool = appState.activeTool.type;
    if (SHAPE_TOOLS.has(tool)) {
      shapeToolFrom.current ??= new Set(elements.map((e) => e.id));
      return;
    }
    if (!shapeToolFrom.current || appState.newElement) return;
    const before = shapeToolFrom.current;
    shapeToolFrom.current = null;
    if (tool !== 'selection' || appState.editingTextElement) return;
    const ids = Object.keys(appState.selectedElementIds);
    const made = ids.length === 1 ? elements.find((e) => e.id === ids[0] && !before.has(e.id)) : undefined;
    if (made && SHAPE_TOOLS.has(made.type) && made.width > 24 && made.height > 24 && !made.boundElements?.some((b) => b.type === 'text'))
      window.setTimeout(() => startEditing(made.id, null, false));
  };

  // When an arrow is finished, attach its loose ends to the components they were dropped on.
  const drawingArrow = useRef<string | null>(null);
  const watchNewArrows = (appState: AppState) => {
    if (appState.newElement?.type === 'arrow') {
      drawingArrow.current = appState.newElement.id;
      return;
    }
    // A multi-point arrow is finished when its editor closes, not when the first segment is drawn.
    if (!drawingArrow.current || appState.newElement || appState.multiElement) return;
    const id = drawingArrow.current;
    drawingArrow.current = null;
    window.setTimeout(() => {
      const a = api.current;
      if (!a) return;
      const elements = a.getSceneElementsIncludingDeleted();
      const arrow = elements.find((e) => e.id === id && !e.isDeleted);
      if (!arrow) return;
      const snap = snapArrow(arrow, elements, 6 / a.getAppState().zoom.value);
      if (!snap) return;
      a.updateScene({
        elements: elements.map((e) => {
          if (e.id === id) return newElementWith(e, snap.patch as never);
          if (snap.targets.includes(e.id) && !e.boundElements?.some((b) => b.id === id))
            return newElementWith(e, { boundElements: [...(e.boundElements ?? []), { id, type: 'arrow' as const }] });
          return e;
        }),
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
    });
  };

  // The toolbar's buttons leave focus on the board, so keyboard shortcuts keep working after a click.
  const keepFocus = (e: MouseEvent) => e.preventDefault();

  return (
    <div
      ref={host}
      className="board-host absolute inset-0"
      onPointerMoveCapture={onPointerMove}
      onPointerDownCapture={onPointerDown}
      onPointerUpCapture={onPointerUp}
      onPointerLeave={() => !armed.current && showHover(null)}
      onDoubleClickCapture={onDoubleClick}
      onDragOverCapture={onDragOver}
      onDropCapture={onDrop}
    >
      <Excalidraw
        excalidrawAPI={(a) => {
          api.current = a;
          // For poking at the board from the console and from browser tests.
          if (import.meta.env.DEV) (window as unknown as { board?: ExcalidrawImperativeAPI }).board = a;
          const s = a.getAppState();
          moveDots(s.scrollX, s.scrollY, s.zoom.value);
        }}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        initialData={initialData as any}
        theme="dark"
        viewModeEnabled={readOnly}
        zenModeEnabled={false}
        aiEnabled={false}
        UIOptions={{
          canvasActions: {
            toggleTheme: false,
            changeViewBackgroundColor: false,
            saveToActiveFile: false,
            loadScene: false,
            export: false,
            saveAsImage: true,
            clearCanvas: !readOnly,
          },
          tools: { image: false },
        }}
        onScrollChange={(x, y, zoom) => {
          moveDots(x, y, zoom.value);
          showHover(null);
        }}
        onChange={(elements, appState, files) => {
          const next = toolbarState(elements, appState);
          setBar((b) => (b.tool === next.tool && b.color === next.color && b.dashed === next.dashed ? b : next));
          if (readOnly) return;
          watchNewShapes(elements, appState);
          watchNewArrows(appState);
          if (!onChange) return;
          const hash = hashElementsVersion(elements);
          if (hash === lastHash.current) return;
          lastHash.current = hash;
          onChange(serializeAsJSON(elements, appState, files, 'local'));
        }}
      >
        <MainMenu>
          <MainMenu.DefaultItems.SaveAsImage />
          <MainMenu.DefaultItems.SearchMenu />
          {!readOnly && <MainMenu.DefaultItems.ClearCanvas />}
          <MainMenu.DefaultItems.Help />
        </MainMenu>
      </Excalidraw>

      {hover && (
        <div className="pointer-events-none absolute inset-0 z-[4]" aria-hidden="true">
          {hover.ports.map(([x, y], i) => (
            <span key={i} className={`board-port${i === hover.hot ? ' board-port--hot' : ''}`} style={{ left: x, top: y }} />
          ))}
        </div>
      )}

      {!readOnly && (
        <>
          <div role="toolbar" aria-label="Drawing tools" className="board-toolbar">
            {TOOLS.map((t) => (
              <button
                key={t.type}
                type="button"
                className="board-tool"
                aria-label={t.label}
                aria-pressed={t.type !== 'database' ? bar.tool === t.type : undefined}
                title={t.key ? `${t.label} — ${t.key}` : `${t.label}: adds one in the middle`}
                onMouseDown={keepFocus}
                onClick={() => pickTool(t.type)}
              >
                {t.icon}
              </button>
            ))}
            <span className="board-toolbar-divider" aria-hidden="true" />
            {COLORS.map((c) => (
              <button
                key={c.ink}
                type="button"
                className="board-swatch"
                aria-label={c.name}
                aria-pressed={bar.color === c.ink}
                title={c.name}
                style={{ '--swatch': c.shown } as CSSProperties}
                onMouseDown={keepFocus}
                onClick={() => restyle({ strokeColor: c.ink })}
              />
            ))}
            <span className="board-toolbar-divider" aria-hidden="true" />
            <button
              type="button"
              className="board-tool"
              aria-label="Dashed"
              aria-pressed={bar.dashed}
              title="Dashed: for async or optional paths"
              onMouseDown={keepFocus}
              onClick={() => restyle({ strokeStyle: bar.dashed ? 'solid' : 'dashed' })}
            >
              {icon(<path d="M4 12h3M10.5 12h3M17 12h3" />)}
            </button>
            <button
              type="button"
              className="board-tool"
              aria-label="Components"
              aria-pressed={paletteOpen}
              title="Components: databases, caches, queues…"
              onMouseDown={keepFocus}
              onClick={() => togglePalette(!paletteOpen)}
            >
              {icon(
                <>
                  <rect x="3" y="3" width="7" height="7" rx="1.5" />
                  <rect x="14" y="3" width="7" height="7" rx="1.5" />
                  <rect x="3" y="14" width="7" height="7" rx="1.5" />
                  <path d="M17.5 14v7M14 17.5h7" />
                </>,
              )}
            </button>
          </div>

          {paletteOpen && <Palette onPick={(c) => place(c)} onClose={() => togglePalette(false)} />}

          <Tip />
        </>
      )}
    </div>
  );
}

/** One tip at a time, changing every few seconds. */
function Tip() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setI((n) => (n + 1) % TIPS.length), 9000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <p key={i} className="board-tip">
      {TIPS[i]}
    </p>
  );
}
