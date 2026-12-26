import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { bracketMatching, defaultHighlightStyle, LanguageDescription, syntaxHighlighting } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState } from '@codemirror/state';
import { drawSelection, EditorView, keymap, lineNumbers } from '@codemirror/view';

export { redo, undo } from '@codemirror/commands';
export { openSearchPanel } from '@codemirror/search';

export function makeEditor(parent: HTMLElement, text: string, name: string, onchange: () => void) {
  const mode = new Compartment();
  const wrapping = new Compartment();
  const language = new Compartment();
  const modeFor = (editing: boolean) => [EditorState.readOnly.of(!editing), EditorView.editable.of(editing)];

  const view = new EditorView({
    parent,
    doc: text,
    extensions: [
      lineNumbers(),
      history(),
      drawSelection(),
      bracketMatching(),
      highlightSelectionMatches(),
      search({ top: true }),
      syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
      keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
      mode.of(modeFor(false)),
      wrapping.of(EditorView.lineWrapping),
      language.of([]),
      EditorView.updateListener.of((u) => { if (u.docChanged) onchange(); }),
      EditorView.contentAttributes.of({ autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' }),
    ],
  });

  // Each language is its own small chunk
  const known = LanguageDescription.matchFilename(languages, name);
  known?.load().then((support) => view.dispatch({ effects: language.reconfigure(support) }));

  return {
    view,
    edit(on: boolean) {
      view.dispatch({ effects: mode.reconfigure(modeFor(on)) });
    },
    wrap(on: boolean) {
      view.dispatch({ effects: wrapping.reconfigure(on ? EditorView.lineWrapping : []) });
    },
  };
}
