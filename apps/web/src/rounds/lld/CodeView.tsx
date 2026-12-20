import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { useEffect, useRef } from 'react';
import { viewerExtensions } from './editor-setup';

/** Read-only code with the editor's look (Fira Code, ligatures, highlighting). */
export function CodeView({ path, content, maxHeight }: { path: string; content: string; maxHeight?: number }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const view = new EditorView({ parent: host.current!, state: EditorState.create({ doc: content, extensions: viewerExtensions(path) }) });
    return () => view.destroy();
  }, [path, content]);
  return <div ref={host} className="overflow-auto" style={{ maxHeight }} />;
}
