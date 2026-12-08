import { useEffect, useRef } from "react";
import { EditorState, Prec, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, hoverTooltip, drawSelection, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentLess, indentMore } from "@codemirror/commands";
import { HighlightStyle, bracketMatching, indentOnInput, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { python } from "@codemirror/lang-python";
import { acceptCompletion, autocompletion, completionStatus, type Completion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { tags } from "@lezer/highlight";
import type { ApiDescriptor } from "../game-core/index.ts";
import type { PythonApiManifest } from "../game-core/api/api-types.ts";
import { computeCompletions, type CompletionKind } from "../editor/completion-engine.ts";
import { createSmartTab } from "../editor/smart-tab.ts";

type Props = {
  value: string;
  onChange: (value: string) => void;
  /** Accessible name of the editing surface. Read once, when the editor is created. */
  ariaLabel: string;
  /** Game API metadata from the registry. Autocomplete and tooltips are built from it, never from a separate list. */
  apis: readonly ApiDescriptor[];
  /** Constants and namespaces (Entities, Grounds, Items, directions) from the same registry. */
  manifest: PythonApiManifest;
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

const COMPLETION_TYPES: Record<CompletionKind, string> = {
  api: "function", constant: "constant", namespace: "namespace", member: "property", builtin: "function", keyword: "keyword",
};

// Tab accepts an open completion, otherwise indents; Shift+Tab dedents. Bound with the highest
// precedence so no other Tab binding can take the key first.
const smartTab = createSmartTab<EditorView>({
  completionActive: view => completionStatus(view.state) === "active",
  acceptCompletion,
  indentMore,
  indentLess,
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
  "&": { height: "100%", backgroundColor: "#2f2f2f", color: "#e6e6e6", fontSize: "15px" },
  "&.cm-focused": { outline: "none", boxShadow: "inset 0 0 0 1px #60730d" },
  ".cm-scroller": { fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", lineHeight: "1.65", overflow: "auto", scrollbarWidth: "thin", scrollbarColor: "#596451 #2f2f2f" },
  ".cm-scroller::-webkit-scrollbar": { width: "8px", height: "8px" },
  ".cm-scroller::-webkit-scrollbar-track": { background: "#2f2f2f" },
  ".cm-scroller::-webkit-scrollbar-thumb": { background: "#596451", border: "2px solid #2f2f2f", borderRadius: "6px" },
  ".cm-scroller::-webkit-scrollbar-thumb:hover": { background: "#71815e" },
  ".cm-content": { padding: "16px 0", caretColor: "#f3f7ef" },
  ".cm-line": { padding: "0 18px 0 12px" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "#f3f7ef" },
  ".cm-selectionBackground": { backgroundColor: "rgba(145,145,145,.42)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": { backgroundColor: "rgba(145,145,145,.42)" },
  ".cm-activeLine": { backgroundColor: "rgba(255,255,255,.04)" },
  ".cm-gutters": { backgroundColor: "#2f2f2f", color: "#879b8d", border: "none", borderRight: "1px solid #3f3f3f" },
  ".cm-activeLineGutter": { backgroundColor: "rgba(255,255,255,.04)", color: "#e6e6e6" },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 12px 0 14px" },
  ".cm-error-line": { backgroundColor: "rgba(219,83,0,.22)", boxShadow: "inset 3px 0 0 #db5300" },
  ".cm-tooltip": { backgroundColor: "#3a3a3a", border: "1px solid #4a4a4a", color: "#e6e6e6" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "#4a5a2a", color: "#fff" },
  ".cm-api-tooltip": { padding: "6px 8px", whiteSpace: "pre-wrap", maxWidth: "340px", fontSize: "12px", lineHeight: "1.55" },
  ".cm-matchingBracket": { backgroundColor: "rgba(96,115,13,.35)", outline: "none" },
}, { dark: true });

/**
 * Reusable CodeMirror 6 editor (Python-like highlighting, line numbers, 4-space
 * indentation). It only edits and reports text; it knows nothing about the game.
 * `value` is controlled: external changes are applied to the document, and edits
 * are reported through `onChange`.
 */
export default function CodeEditor({ value, onChange, ariaLabel, apis, manifest, errorLine }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const apisRef = useRef(apis);
  apisRef.current = apis;
  const manifestRef = useRef(manifest);
  manifestRef.current = manifest;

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
          Prec.highest(keymap.of([smartTab])),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          python(),
          errorLineField,
          autocompletion({
            override: [(context: CompletionContext): CompletionResult | null => {
              const result = computeCompletions({
                text: context.state.doc.toString(),
                pos: context.pos,
                explicit: context.explicit,
                apis: apisRef.current,
                manifest: manifestRef.current,
              });
              if (!result) return null;
              return {
                from: result.from,
                options: result.options.map((option): Completion => ({
                  label: option.label,
                  type: COMPLETION_TYPES[option.kind],
                  detail: option.detail,
                  boost: option.boost,
                  info: () => { const node = document.createElement("div"); node.className = "cm-api-tooltip"; node.textContent = option.info; return node; },
                  // Inserting never runs anything; a locked API is inserted like any other name.
                  apply: (view, _completion, from, to) => view.dispatch({
                    changes: { from, to, insert: option.insert },
                    selection: { anchor: from + option.cursor },
                    userEvent: "input.complete",
                  }),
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
