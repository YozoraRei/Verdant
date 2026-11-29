import { useEffect, useRef } from "react";
import { EditorState } from "@codemirror/state";
import { EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { HighlightStyle, bracketMatching, indentOnInput, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { python } from "@codemirror/lang-python";
import { tags } from "@lezer/highlight";

type Props = {
  value: string;
  onChange: (value: string) => void;
  /** Accessible name of the editing surface. Read once, when the editor is created. */
  ariaLabel: string;
};

// Colors reuse the palette of the previous textarea-based editor.
const highlightStyle = HighlightStyle.define([
  { tag: tags.comment, color: "#789985", fontStyle: "italic" },
  { tag: [tags.string, tags.special(tags.string)], color: "#60730d" },
  { tag: [tags.number, tags.bool, tags.null], color: "#ffffff" },
  { tag: [tags.keyword, tags.controlKeyword, tags.operatorKeyword, tags.definitionKeyword, tags.self], color: "#c49a3a" },
  { tag: [tags.function(tags.variableName), tags.standard(tags.variableName)], color: "#db5300" },
]);

const theme = EditorView.theme({
  "&": { height: "100%", backgroundColor: "#2f2f2f", color: "#e6e6e6", fontSize: "12px" },
  "&.cm-focused": { outline: "none", boxShadow: "inset 0 0 0 1px #60730d" },
  ".cm-scroller": { fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", lineHeight: "1.75", overflow: "auto" },
  ".cm-content": { padding: "12px 0", caretColor: "#f3f7ef" },
  ".cm-line": { padding: "0 15px 0 8px" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "#f3f7ef" },
  ".cm-selectionBackground": { backgroundColor: "rgba(145,145,145,.42)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": { backgroundColor: "rgba(145,145,145,.42)" },
  ".cm-activeLine": { backgroundColor: "rgba(255,255,255,.04)" },
  ".cm-gutters": { backgroundColor: "#2f2f2f", color: "#879b8d", border: "none", borderRight: "1px solid #3f3f3f" },
  ".cm-activeLineGutter": { backgroundColor: "rgba(255,255,255,.04)", color: "#e6e6e6" },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 10px 0 12px" },
  ".cm-matchingBracket": { backgroundColor: "rgba(96,115,13,.35)", outline: "none" },
}, { dark: true });

/**
 * Reusable CodeMirror 6 editor (Python-like highlighting, line numbers, 4-space
 * indentation). It only edits and reports text; it knows nothing about the game.
 * `value` is controlled: external changes are applied to the document, and edits
 * are reported through `onChange`.
 */
export default function CodeEditor({ value, onChange, ariaLabel }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightActiveLine(),
          drawSelection(),
          history(),
          indentOnInput(),
          bracketMatching(),
          indentUnit.of("    "),
          EditorState.tabSize.of(4),
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          python(),
          syntaxHighlighting(highlightStyle),
          theme,
          EditorView.contentAttributes.of({
            "aria-label": ariaLabel,
            spellcheck: "false",
            autocapitalize: "off",
            autocorrect: "off",
          }),
          EditorView.updateListener.of(update => {
            if (update.docChanged) onChangeRef.current(update.state.doc.toString());
          }),
        ],
      }),
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // The view is created once; `value` changes are synced by the effect below.
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || view.state.doc.toString() === value) return;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });
  }, [value]);

  return <div className="code-editor" ref={hostRef} />;
}
