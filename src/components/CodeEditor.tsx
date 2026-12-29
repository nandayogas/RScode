import { useEffect, useRef } from 'react';
import { basicSetup, EditorView } from 'codemirror';
import { EditorState, type Extension } from '@codemirror/state';
import { javascript } from '@codemirror/lang-javascript';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { python } from '@codemirror/lang-python';
import { rust } from '@codemirror/lang-rust';
import { oneDark } from '@codemirror/theme-one-dark';

function languageFor(path: string): Extension[] {
  const lower = path.toLowerCase();
  if (/\.(m?js|cjs)$/.test(lower)) return [javascript()];
  if (/\.(tsx?|jsx)$/.test(lower)) return [javascript({ typescript: true, jsx: true })];
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return [html()];
  if (lower.endsWith('.css')) return [css()];
  if (lower.endsWith('.json')) return [json()];
  if (lower.endsWith('.md')) return [markdown()];
  if (lower.endsWith('.py')) return [python()];
  if (lower.endsWith('.rs')) return [rust()];
  return [];
}

interface Props {
  path: string;
  value: string;
  onChange: (path: string, value: string) => void;
}

export function CodeEditor({ path, value, onChange }: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const statesRef = useRef(new Map<string, EditorState>());
  const currentPathRef = useRef(path);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!hostRef.current) return;
    const makeState = (filePath: string, doc: string) => EditorState.create({
      doc,
      extensions: [
        basicSetup,
        oneDark,
        ...languageFor(filePath),
        EditorView.lineWrapping,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) onChangeRef.current(currentPathRef.current, update.state.doc.toString());
        }),
      ],
    });

    if (!viewRef.current) {
      const state = statesRef.current.get(path) ?? makeState(path, value);
      viewRef.current = new EditorView({ state, parent: hostRef.current });
      currentPathRef.current = path;
      return;
    }

    if (currentPathRef.current !== path) {
      statesRef.current.set(currentPathRef.current, viewRef.current.state);
      const nextState = statesRef.current.get(path) ?? makeState(path, value);
      // If the stored state is stale versus persisted project content, persisted content wins.
      const stateToUse = nextState.doc.toString() === value ? nextState : makeState(path, value);
      viewRef.current.setState(stateToUse);
      currentPathRef.current = path;
    }
    // value is intentionally not a dependency: editor owns the document while typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  useEffect(() => () => {
    viewRef.current?.destroy();
    viewRef.current = null;
  }, []);

  return <div className="editor-host" ref={hostRef} aria-label={`Editor ${path}`} />;
}
