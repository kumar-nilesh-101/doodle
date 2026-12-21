import { useEffect, useMemo, useRef, useState } from 'react';
import { bestComponent, searchComponents, SHOWN, type Component, type Shape } from './components';

/** The data a component carries while it's dragged onto the board. */
export const DRAG_TYPE = 'application/x-doodle-component';

/** A small drawing of each shape, for the list. */
function Glyph({ shape, color }: { shape: Shape; color: string }) {
  const p = { fill: 'none', stroke: color, strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const g: Record<Shape, React.ReactNode> = {
    box: <rect x="2" y="5" width="20" height="14" rx="3" {...p} />,
    stack: (
      <>
        <rect x="6" y="2" width="16" height="12" rx="3" {...p} opacity={0.5} />
        <rect x="2" y="7" width="16" height="12" rx="3" {...p} />
      </>
    ),
    cylinder: (
      <>
        <ellipse cx="12" cy="5" rx="8" ry="2.6" {...p} />
        <path d="M4 5v14c0 1.5 3.6 2.6 8 2.6s8-1.1 8-2.6V5" {...p} />
      </>
    ),
    queue: (
      <>
        <rect x="2" y="6" width="20" height="12" rx="3" {...p} />
        <path d="M14 9v6M17 9v6M20 9v6" {...p} strokeWidth={1.2} />
      </>
    ),
    diamond: <path d="M12 3 22 12 12 21 2 12z" {...p} />,
    circle: <ellipse cx="12" cy="12" rx="10" ry="7.5" {...p} />,
    cloud: <ellipse cx="12" cy="12" rx="10" ry="7" {...p} strokeDasharray="3 2.4" />,
    person: (
      <>
        <circle cx="12" cy="5.5" r="3" {...p} />
        <path d="M12 8.5v7M7.5 11h9M8.5 21l3.5-5.5 3.5 5.5" {...p} />
      </>
    ),
    boundary: <rect x="2" y="4" width="20" height="16" rx="3" {...p} strokeDasharray="3 2.4" />,
    note: <path d="M4 15c3-1 4-4 7-4s3 3 6 2 3-4 3-4" {...p} />,
    step: (
      <>
        <circle cx="12" cy="12" r="8" {...p} />
        <path d="M11 9l2-1v8" {...p} />
      </>
    ),
  };
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      {g[shape]}
    </svg>
  );
}

interface Props {
  onPick: (c: Component) => void;
  onClose: () => void;
}

/** Every component, grouped and searchable. Click one to add it in the middle of the view, or drag it where it goes. */
export default function Palette({ onPick, onClose }: Props) {
  const [q, setQ] = useState('');
  const [shut, setShut] = useState<Set<string>>(() => new Set());
  const groups = useMemo(() => searchComponents(q), [q]);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => search.current?.focus(), []);

  return (
    <aside className="board-palette" aria-label="Components">
      <div className="flex items-center justify-between px-3 pt-3 pb-2">
        <h2 className="text-[12px] font-semibold tracking-[.04em] text-muted uppercase">Components</h2>
        <button type="button" onClick={onClose} aria-label="Hide components" className="board-palette-close">
          ×
        </button>
      </div>
      <div className="px-3 pb-2">
        <input
          ref={search}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation(); // the board's single-key shortcuts stay out of the search
            if (e.key === 'Enter') {
              const best = bestComponent(q);
              if (best) onPick(best);
            }
            if (e.key === 'Escape') (q ? setQ('') : onClose());
          }}
          placeholder="Search: cache, kafka, s3…"
          aria-label="Search components"
          className="board-palette-search"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-3">
        {groups.length === 0 && <p className="px-2 py-4 text-[12px] text-faint">Nothing matches. A plain box (R) works for anything.</p>}
        {groups.map((g) => {
          const open = q !== '' || !shut.has(g.name);
          return (
            <section key={g.name}>
              <button
                type="button"
                aria-expanded={open}
                className="board-palette-group"
                onClick={() =>
                  setShut((s) => {
                    const n = new Set(s);
                    if (n.has(g.name)) n.delete(g.name);
                    else n.add(g.name);
                    return n;
                  })
                }
              >
                <span className="size-2 rounded-full" style={{ background: SHOWN[g.ink] }} />
                <span className="flex-1 text-left">{g.name}</span>
                <span className="text-faint">{g.items.length}</span>
              </button>
              {open && (
                <ul>
                  {g.items.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData(DRAG_TYPE, c.id);
                          e.dataTransfer.effectAllowed = 'copy';
                        }}
                        onClick={() => onPick(c)}
                        className="board-palette-item"
                        title={c.keywords ? `${c.name} — ${c.keywords}` : c.name}
                      >
                        <Glyph shape={c.shape} color={SHOWN[c.ink]} />
                        <span className="truncate">{c.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </aside>
  );
}
