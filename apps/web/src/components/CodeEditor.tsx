import { useEffect, useRef } from "react";
import { EditorState, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, hoverTooltip, drawSelection, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { HighlightStyle, bracketMatching, indentOnInput, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { python } from "@codemirror/lang-python";
import { autocompletion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { tags } from "@lezer/highlight";
import type { ApiDescriptor } from "../game-core/index.ts";

type Props = {
  value: string;
  onChange: (value: string) => void;
  /** Accessible name of the editing surface. Read once, when the editor is created. */
  ariaLabel: string;
  /** Game API metadata from the registry. Autocomplete and tooltips are built from it, never from a separate list. */
  apis: readonly ApiDescriptor[];
  /** 1-based line to mark as the location of the last error, or null. */
  errorLine: number | null;
};

const setErrorLine = StateEffect.define<number | null>();
const errorLineMark = Decoration.line({ class: "cm-error-line" });
const errorLineField = StateField.define({
  create: () => Decoration.none,
  update(decorations, transaction) {
    let next = decorations.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (!effect.is(setErrorLine)) continue;
      const line = effect.value;
      next = line !== null && line >= 1 && line <= transaction.state.doc.lines
        ? Decoration.set([errorLineMark.range(transaction.state.doc.line(line).from)])
        : Decoration.none;
    }
    return next;
  },
  provide: field => EditorView.decorations.from(field),
});

function describeApi(api: ApiDescriptor): string {
  const lines = [`${api.signature} -> ${api.returns}`, api.summary];
  for (const param of api.params) lines.push(`${param.name}: ${param.description}`);
  lines.push(api.kind === "action" ? `Takes ${api.ticks} game tick${api.ticks === 1 ? "" : "s"}.` : "Instant; takes no game time.");
  if (!api.unlocked && api.unlockHint) lines.push(`Locked. ${api.unlockHint}`);
  return lines.join("\n");
}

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
  ".cm-error-line": { backgroundColor: "rgba(219,83,0,.22)", boxShadow: "inset 3px 0 0 #db5300" },
  ".cm-tooltip": { backgroundColor: "#3a3a3a", border: "1px solid #4a4a4a", color: "#e6e6e6" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "#4a5a2a", color: "#fff" },
  ".cm-api-tooltip": { padding: "6px 8px", whiteSpace: "pre-wrap", maxWidth: "340px", fontSize: "11px", lineHeight: "1.5" },
  ".cm-matchingBracket": { backgroundColor: "rgba(96,115,13,.35)", outline: "none" },
}, { dark: true });

/**
 * Reusable CodeMirror 6 editor (Python-like highlighting, line numbers, 4-space
 * indentation). It only edits and reports text; it knows nothing about the game.
 * `value` is controlled: external changes are applied to the document, and edits
 * are reported through `onChange`.
 */
export default function CodeEditor({ value, onChange, ariaLabel, apis, errorLine }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const apisRef = useRef(apis);
  apisRef.current = apis;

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
          errorLineField,
          autocompletion({
            override: [(context: CompletionContext): CompletionResult | null => {
              const word = context.matchBefore(/[A-Za-z_][A-Za-z0-9_]*/);
              if (!word || (word.from === word.to && !context.explicit)) return null;
              return {
                from: word.from,
                options: apisRef.current.map(api => ({
                  label: api.name,
                  type: "function",
                  detail: api.unlocked ? api.signature.slice(api.name.length) : " 🔒 locked",
                  info: () => { const node = document.createElement("div"); node.className = "cm-api-tooltip"; node.textContent = describeApi(api); return node; },
                  boost: api.unlocked ? 1 : -1,
                })),
                validFor: /^[A-Za-z0-9_]*$/,
              };
            }],
          }),
          hoverTooltip((view, pos) => {
            const { from, text } = view.state.doc.lineAt(pos);
            const offset = pos - from;
            for (const match of text.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) {
              const start = match.index ?? 0;
              if (offset < start || offset > start + match[0].length) continue;
              const api = apisRef.current.find(candidate => candidate.name === match[0]);
              if (!api) return null;
              return {
                pos: from + start, end: from + start + match[0].length, above: true,
                create: () => { const dom = document.createElement("div"); dom.className = "cm-api-tooltip"; dom.textContent = describeApi(api); return { dom }; },
              };
            }
            return null;
          }),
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

  useEffect(() => {
    viewRef.current?.dispatch({ effects: setErrorLine.of(errorLine) });
  }, [errorLine]);

  return <div className="code-editor" ref={hostRef} />;
}
