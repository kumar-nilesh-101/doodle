import '@excalidraw/excalidraw/index.css';
import { Excalidraw, hashElementsVersion, restoreElements, serializeAsJSON } from '@excalidraw/excalidraw';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { useMemo, useRef } from 'react';

declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string;
  }
}
// Fonts are served by this app (see vite.config.ts), so boards work offline.
window.EXCALIDRAW_ASSET_PATH = '/excalidraw-assets/';

interface Props {
  /** A saved board (Excalidraw JSON), or null for a blank one. */
  initial: string | null;
  readOnly?: boolean;
  onChange?: (json: string) => void;
}

/** A plain Excalidraw board in the app's dark theme. Saves only when the drawing changes. */
export default function Whiteboard({ initial, readOnly, onChange }: Props) {
  const api = useRef<ExcalidrawImperativeAPI | null>(null);

  const initialData = useMemo(() => {
    // White on purpose: Excalidraw's dark theme inverts the canvas, so white shows as near-black.
    if (!initial) return { appState: { viewBackgroundColor: '#ffffff' } };
    try {
      const d = JSON.parse(initial) as { elements?: unknown[]; appState?: Record<string, unknown>; files?: Record<string, unknown> };
      return {
        elements: d.elements ?? [],
        appState: { ...d.appState, viewBackgroundColor: '#ffffff', collaborators: new Map() },
        files: d.files ?? {},
        scrollToContent: true,
      };
    } catch {
      return { appState: { viewBackgroundColor: '#ffffff' } };
    }
  }, [initial]);

  // What's already saved, so loading the board (and selecting, zooming…) doesn't save again.
  const lastHash = useRef<number | null>(null);
  if (lastHash.current === null) {
    const els = (initialData as { elements?: unknown[] }).elements ?? [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    lastHash.current = hashElementsVersion(restoreElements(els as any, null));
  }

  return (
    <div className="board-host absolute inset-0">
      <Excalidraw
        excalidrawAPI={(a) => (api.current = a)}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        initialData={initialData as any}
        theme="dark"
        viewModeEnabled={readOnly}
        zenModeEnabled={false}
        aiEnabled={false}
        UIOptions={{
          canvasActions: { toggleTheme: false, saveToActiveFile: false, loadScene: false, export: false, saveAsImage: true, clearCanvas: !readOnly },
          tools: { image: false },
        }}
        onChange={(elements, appState, files) => {
          if (readOnly || !onChange) return;
          const hash = hashElementsVersion(elements);
          if (hash === lastHash.current) return;
          lastHash.current = hash;
          onChange(serializeAsJSON(elements, appState, files, 'local'));
        }}
      />
    </div>
  );
}
