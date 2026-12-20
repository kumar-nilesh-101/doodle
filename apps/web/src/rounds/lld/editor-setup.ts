/**
 * CodeMirror setup shared by the editor and read-only code views: Fira Code with ligatures,
 * the app's dark palette, language support, a breakpoint gutter and the paused-line highlight.
 */
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { go } from '@codemirror/lang-go';
import { java } from '@codemirror/lang-java';
import { javascript } from '@codemirror/lang-javascript';
import { bracketMatching, foldGutter, HighlightStyle, indentOnInput, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { EditorState, RangeSet, StateEffect, StateField, type Extension } from '@codemirror/state';
import {
  Decoration,
  drawSelection,
  EditorView,
  gutter,
  GutterMarker,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  type DecorationSet,
} from '@codemirror/view';
import { tags as t } from '@lezer/highlight';

export function languageFor(path: string): Extension {
  if (path.endsWith('.java')) return java();
  if (path.endsWith('.go')) return go();
  if (path.endsWith('.ts') || path.endsWith('.js')) return javascript({ typescript: path.endsWith('.ts') });
  return [];
}

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.controlKeyword, t.operatorKeyword, t.definitionKeyword, t.moduleKeyword], color: '#ff9e7a' },
  { tag: [t.typeName, t.className, t.namespace, t.standard(t.typeName)], color: '#8fb3ff' },
  { tag: [t.string, t.special(t.string), t.regexp, t.character], color: '#b7e08a' },
  { tag: [t.number, t.bool, t.null, t.atom], color: '#f0b341' },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: '#7d8089', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#f2d7a0' },
  { tag: [t.annotation, t.meta], color: '#c9a4ff' },
  { tag: [t.propertyName], color: '#d4d5da' },
  { tag: [t.operator, t.punctuation, t.bracket], color: '#a1a3ab' },
  { tag: t.invalid, color: '#ff8a7a' },
]);

const theme = EditorView.theme(
  {
    '&': { height: '100%', backgroundColor: '#0f1013', color: '#d4d5da', fontSize: '13px' },
    '.cm-scroller': {
      fontFamily: "var(--font-code)",
      fontFeatureSettings: "'liga' on, 'calt' on",
      fontVariantLigatures: 'contextual',
      lineHeight: '1.75',
    },
    '.cm-content': { padding: '12px 0', caretColor: '#f0b341' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: '#f0b341', borderLeftWidth: '2px' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: '#2c3446 !important' },
    '.cm-activeLine': { backgroundColor: 'rgb(255 255 255 / 0.025)' },
    '.cm-gutters': { backgroundColor: '#0f1013', color: '#4e5159', border: 'none' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: '#a1a3ab' },
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 10px 0 4px', minWidth: '28px' },
    '.cm-foldGutter .cm-gutterElement': { color: '#4e5159' },
    '.cm-matchingBracket': { backgroundColor: 'rgb(240 179 65 / 0.18)', outline: 'none' },
    '.cm-selectionMatch': { backgroundColor: 'rgb(143 179 255 / 0.12)' },
    '.cm-tooltip': { backgroundColor: '#1c1d22', border: '1px solid #2a2c32', color: '#ececef' },
    '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: '#2a2c32', color: '#ececef' },
    '.cm-panels': { backgroundColor: '#15161a', color: '#ececef' },
    '.cm-searchMatch': { backgroundColor: 'rgb(240 179 65 / 0.25)' },
    '.cm-breakpoint-gutter .cm-gutterElement': { width: '18px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' },
    '.cm-bp': { width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#ff6b5e' },
    '.cm-bp-ghost': { width: '10px', height: '10px', borderRadius: '50%', backgroundColor: 'rgb(255 107 94 / 0.35)' },
    '.cm-paused-line': { backgroundColor: 'rgb(240 179 65 / 0.16)', boxShadow: 'inset 3px 0 0 #f0b341' },
  },
  { dark: true },
);

// ---------------------------------------------------------------------------------------------
// Breakpoints: a gutter of markers that move with edits.
// ---------------------------------------------------------------------------------------------

class BreakpointMarker extends GutterMarker {
  toDOM() {
    const el = document.createElement('div');
    el.className = 'cm-bp';
    el.title = 'Breakpoint';
    return el;
  }
}
const bpMarker = new BreakpointMarker();

export const setBreakpoints = StateEffect.define<number[]>();
const toggleBreakpoint = StateEffect.define<number>();

export const breakpointField = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(set, tr) {
    set = set.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setBreakpoints)) {
        const lines = [...new Set(e.value)].filter((l) => l >= 1 && l <= tr.state.doc.lines).sort((a, b) => a - b);
        set = RangeSet.of(lines.map((l) => bpMarker.range(tr.state.doc.line(l).from)));
      } else if (e.is(toggleBreakpoint)) {
        let has = false;
        set.between(e.value, e.value, () => {
          has = true;
        });
        set = has ? set.update({ filter: (from) => from !== e.value }) : set.update({ add: [bpMarker.range(e.value)] });
      }
    }
    return set;
  },
});

export function breakpointLines(state: EditorState): number[] {
  const out: number[] = [];
  const it = state.field(breakpointField).iter();
  while (it.value) {
    out.push(state.doc.lineAt(it.from).number);
    it.next();
  }
  return [...new Set(out)];
}

function breakpointGutter(onChange: (lines: number[]) => void): Extension {
  return [
    breakpointField,
    gutter({
      class: 'cm-breakpoint-gutter',
      markers: (v) => v.state.field(breakpointField),
      initialSpacer: () => bpMarker,
      domEventHandlers: {
        mousedown(view, line) {
          view.dispatch({ effects: toggleBreakpoint.of(line.from) });
          return true;
        },
      },
    }),
    // F9 toggles a breakpoint on the cursor's line, as in VS Code.
    keymap.of([
      {
        key: 'F9',
        run: (view) => {
          view.dispatch({ effects: toggleBreakpoint.of(view.state.doc.lineAt(view.state.selection.main.head).from) });
          return true;
        },
      },
    ]),
    EditorView.updateListener.of((u) => {
      const changed = u.transactions.some((tr) => tr.effects.some((e) => e.is(toggleBreakpoint) || e.is(setBreakpoints))) || u.docChanged;
      if (changed) onChange(breakpointLines(u.state));
    }),
  ];
}

// ---------------------------------------------------------------------------------------------
// The line the debugger is paused on.
// ---------------------------------------------------------------------------------------------

export const setPausedLine = StateEffect.define<number | null>();
const pausedDeco = Decoration.line({ class: 'cm-paused-line' });

const pausedField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setPausedLine)) {
        deco = e.value && e.value <= tr.state.doc.lines ? Decoration.set([pausedDeco.range(tr.state.doc.line(e.value).from)]) : Decoration.none;
      }
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// ---------------------------------------------------------------------------------------------

export interface SetupOptions {
  path: string;
  readOnly: boolean;
  onDocChange?: (text: string) => void;
  onBreakpoints?: (lines: number[]) => void;
  extraKeys?: Extension;
}

export function editorExtensions(o: SetupOptions): Extension[] {
  return [
    lineNumbers(),
    ...(o.onBreakpoints ? [breakpointGutter(o.onBreakpoints)] : []),
    foldGutter(),
    highlightActiveLineGutter(),
    history(),
    drawSelection(),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    autocompletion(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    indentUnit.of(o.path.endsWith('.go') ? '\t' : '    '),
    EditorState.tabSize.of(4),
    ...(o.extraKeys ? [o.extraKeys] : []),
    keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...completionKeymap, indentWithTab]),
    languageFor(o.path),
    syntaxHighlighting(highlight),
    theme,
    pausedField,
    EditorState.readOnly.of(o.readOnly),
    EditorView.editable.of(!o.readOnly),
    EditorView.contentAttributes.of({ 'aria-label': `${o.path}${o.readOnly ? ' (read-only)' : ''}`, spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off' }),
    EditorView.updateListener.of((u) => {
      if (u.docChanged && o.onDocChange) o.onDocChange(u.state.doc.toString());
    }),
  ];
}

/** Extensions for a read-only viewer (reference code, review). */
export function viewerExtensions(path: string): Extension[] {
  return [lineNumbers(), languageFor(path), syntaxHighlighting(highlight), theme, EditorState.readOnly.of(true), EditorView.editable.of(false), drawSelection()];
}
