import { EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { useEffect, useRef } from 'react';
import type { CodeFile } from '@doodle/rounds';
import { editorExtensions, setBreakpoints, setPausedLine } from './editor-setup';

interface Props {
  files: CodeFile[];
  active: string;
  onChange: (path: string, content: string) => void;
  breakpoints: Record<string, number[]>;
  onBreakpoints: (path: string, lines: number[]) => void;
  paused: { path: string; line: number } | null;
  onRun: () => void;
}

/**
 * One CodeMirror view; each file keeps its own state (undo history, selection, scroll) while
 * you switch tabs.
 */
export function CodeEditor({ files, active, onChange, breakpoints, onBreakpoints, paused, onRun }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const states = useRef(new Map<string, EditorState>());
  const shownPath = useRef<string | null>(null);
  const cb = useRef({ onChange, onBreakpoints, onRun });
  cb.current = { onChange, onBreakpoints, onRun };

  const makeState = (f: CodeFile) => {
    const s = EditorState.create({
      doc: f.content,
      extensions: editorExtensions({
        path: f.path,
        readOnly: f.readonly,
        onDocChange: (text) => cb.current.onChange(f.path, text),
        onBreakpoints: (lines) => cb.current.onBreakpoints(f.path, lines),
        extraKeys: keymap.of([{ key: 'Mod-Enter', run: () => (cb.current.onRun(), true), preventDefault: true }]),
      }),
    });
    const bps = breakpoints[f.path];
    return bps?.length ? s.update({ effects: setBreakpoints.of(bps) }).state : s;
  };

  const stateFor = (f: CodeFile) => {
    const cached = states.current.get(f.path);
    // Given files can change when a stage unlocks; rebuild them when their text differs.
    if (cached && (!f.readonly || cached.doc.toString() === f.content)) return cached;
    const s = makeState(f);
    states.current.set(f.path, s);
    return s;
  };

  useEffect(() => {
    view.current = new EditorView({ parent: host.current! });
    return () => {
      view.current?.destroy();
      view.current = null;
    };
  }, []);

  useEffect(() => {
    const v = view.current;
    const f = files.find((x) => x.path === active);
    if (!v || !f) return;
    if (shownPath.current !== active) {
      // Keep the file we're leaving exactly as it was (undo history, cursor, scroll).
      if (shownPath.current) states.current.set(shownPath.current, v.state);
      v.setState(stateFor(f));
      shownPath.current = active;
    } else if (f.readonly && v.state.doc.toString() !== f.content) {
      states.current.delete(active);
      v.setState(stateFor(f));
    }
    v.dispatch({ effects: setPausedLine.of(paused?.path === active ? paused.line : null) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, files]);

  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const line = paused?.path === active ? paused.line : null;
    v.dispatch({ effects: setPausedLine.of(line) });
    if (line && line <= v.state.doc.lines) {
      v.dispatch({ effects: EditorView.scrollIntoView(v.state.doc.line(line).from, { y: 'center' }) });
    }
  }, [paused, active]);

  // Forget states of files that were deleted.
  useEffect(() => {
    const paths = new Set(files.map((f) => f.path));
    for (const p of states.current.keys()) if (!paths.has(p)) states.current.delete(p);
  }, [files]);

  return <div ref={host} className="h-full min-h-0 overflow-hidden" />;
}
