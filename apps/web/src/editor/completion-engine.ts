import type { ApiDescriptor, ParamType, PythonApiManifest } from "../game-core/api/api-types.ts";
import { PYTHON_BUILTINS, PYTHON_KEYWORDS } from "./python-vocabulary.ts";

export type CompletionKind = "api" | "constant" | "namespace" | "member" | "builtin" | "keyword";

export type EngineOption = Readonly<{
  label: string;
  kind: CompletionKind;
  detail: string;
  info: string;
  /** Higher sorts first. */
  boost: number;
  locked: boolean;
  /** Text to insert in place of the typed word. */
  insert: string;
  /** Caret offset inside `insert` after applying. */
  cursor: number;
}>;

export type EngineResult = Readonly<{ from: number; options: readonly EngineOption[] }>;

export type EngineInput = Readonly<{
  /** Whole document. */
  text: string;
  /** Caret offset. */
  pos: number;
  /** True when the user asked for completions (Ctrl+Space) rather than typing. */
  explicit: boolean;
  apis: readonly ApiDescriptor[];
  manifest: PythonApiManifest;
}>;

export type LexicalContext = "code" | "comment" | "string";

/** Is `pos` in code, in a `#` comment, or inside a string literal (single, double or triple quoted)? */
export function lexicalContextAt(text: string, pos: number): LexicalContext {
  let i = 0;
  while (i < pos) {
    const char = text[i];
    if (char === "#") {
      const end = text.indexOf("\n", i);
      if (end === -1 || end >= pos) return "comment";
      i = end + 1;
    } else if (char === "'" || char === '"') {
      const triple = text.startsWith(char.repeat(3), i);
      const quote = triple ? char.repeat(3) : char;
      i += quote.length;
      for (;;) {
        if (i >= pos) return "string";
        if (text[i] === "\\") { i += 2; continue; }
        if (text.startsWith(quote, i)) { i += quote.length; break; }
        if (!triple && text[i] === "\n") break; // unterminated single-line string ends at the line break
        i += 1;
      }
    } else {
      i += 1;
    }
  }
  return "code";
}

type CallContext = Readonly<{ callee: string; argIndex: number }>;

/** The innermost call whose parenthesis is still open at the end of `prefix`, and the argument being typed. */
export function enclosingCall(prefix: string): CallContext | null {
  const stack: Array<{ callee: string | null; argIndex: number }> = [];
  let i = 0;
  while (i < prefix.length) {
    const char = prefix[i];
    if (char === "'" || char === '"') {
      const end = prefix.indexOf(char, i + 1);
      if (end === -1) return null;
      i = end + 1;
      continue;
    }
    if (char === "(") {
      const callee = /([A-Za-z_]\w*)\s*$/.exec(prefix.slice(0, i))?.[1] ?? null;
      stack.push({ callee, argIndex: 0 });
    } else if (char === ")") stack.pop();
    else if (char === "," && stack.length > 0) stack[stack.length - 1].argIndex += 1;
    i += 1;
  }
  const top = stack[stack.length - 1];
  return top && top.callee ? { callee: top.callee, argIndex: top.argIndex } : null;
}

const PARAM_BOOST: Readonly<Record<ParamType, (option: { label: string; kind: CompletionKind }, manifest: PythonApiManifest) => boolean>> = {
  direction: (option, manifest) => option.kind === "constant" && option.label in manifest.constants,
  entity: option => (option.kind === "constant" && ["grass", "bush", "carrot", "tree", "pumpkin", "sunflower", "cactus", "wheat", "rice"].includes(option.label)) || (option.kind === "namespace" && option.label === "flower"),
  building: option => option.kind === "constant" && ["beehive", "barn", "henhouse"].includes(option.label),
  animal: option => option.kind === "constant" && ["cow", "sheep", "pig", "chicken", "duck"].includes(option.label),
  item: option => option.kind === "namespace" && option.label === "Items",
  integer: () => false,
  thing: option => (option.kind === "constant" && ["grass", "bush", "carrot", "tree", "pumpkin", "sunflower", "cactus"].includes(option.label)) || (option.kind === "namespace" && ["Grounds", "Items", "Unlocks"].includes(option.label)),
};

function describeApi(api: ApiDescriptor): string {
  const lines = [`${api.signature} -> ${api.returns}`, api.summary];
  for (const param of api.params) lines.push(`${param.name}: ${param.description}`);
  lines.push(api.kind === "action" ? `Takes ${api.ticks} game tick${api.ticks === 1 ? "" : "s"}.` : "Instant; takes no game time.");
  if (!api.unlocked) lines.push(`Locked. ${api.unlockHint ?? "Not available yet."}`);
  return lines.join("\n");
}

function callInsert(name: string, hasParams: boolean, nextChar: string): Pick<EngineOption, "insert" | "cursor"> {
  if (nextChar === "(") return { insert: name, cursor: name.length };
  return { insert: `${name}()`, cursor: hasParams ? name.length + 1 : name.length + 2 };
}

/**
 * Computes completions for the caret position. Pure: it knows nothing about CodeMirror.
 * Everything offered comes from the registry/manifest (Game API, constants, namespaces and their
 * members) or from the verified Python vocabulary. Locked APIs are listed but flagged.
 */
export function computeCompletions({ text, pos, explicit, apis, manifest }: EngineInput): EngineResult | null {
  if (lexicalContextAt(text, pos) !== "code") return null;

  const lineStart = text.lastIndexOf("\n", pos - 1) + 1;
  const prefix = text.slice(lineStart, pos);
  const partial = /[A-Za-z_]\w*$|$/.exec(prefix)![0];
  const wordStart = prefix.length - partial.length;
  const from = lineStart + wordStart;
  const before = prefix.slice(0, wordStart);
  const nextChar = text[pos] ?? "";

  // A name being defined or a loop variable: nothing sensible to suggest.
  if (/^\s*(def|class)\s+$/.test(before) || /^\s*for\s+$/.test(before)) return null;
  // Numbers such as `12ab` or `3.`
  if (/[0-9]$/.test(before)) return null;

  if (before.endsWith(".")) {
    const owner = /(^|[^\w.])([A-Za-z_]\w*)\.$/.exec(before)?.[2];
    const members = owner ? manifest.namespaces[owner] : undefined;
    if (!owner || !members) return null;
    const options: EngineOption[] = Object.entries(members)
      .filter(([name]) => name.toLowerCase().startsWith(partial.toLowerCase()))
      .map(([name, value]) => ({
        label: name, kind: "member" as const, detail: ` ${owner}.${name}`, info: `${owner}.${name} (value "${value}")`,
        boost: 10, locked: false, insert: name, cursor: name.length,
      }));
    return options.length > 0 ? { from, options } : null;
  }

  if (partial === "" && !explicit) return null;
  const matches = (name: string) => name.toLowerCase().startsWith(partial.toLowerCase());
  const options: EngineOption[] = [];

  for (const api of apis) {
    if (!matches(api.name)) continue;
    options.push({
      label: api.name, kind: "api", detail: api.unlocked ? ` ${api.signature.slice(api.name.length)} → ${api.returns}` : " 🔒 locked",
      info: describeApi(api), boost: api.unlocked ? 20 : 5, locked: !api.unlocked,
      ...callInsert(api.name, api.params.length > 0, nextChar),
    });
  }
  for (const [name, value] of Object.entries(manifest.constants)) {
    if (matches(name)) options.push({ label: name, kind: "constant", detail: " direction", info: `${name} (value "${value}")`, boost: 15, locked: false, insert: name, cursor: name.length });
  }
  for (const [name, members] of Object.entries(manifest.namespaces)) {
    if (matches(name)) options.push({ label: name, kind: "namespace", detail: ` ${Object.keys(members).join(", ")}`, info: `${name}: ${Object.keys(members).map(member => `${name}.${member}`).join(", ")}`, boost: 15, locked: false, insert: name, cursor: name.length });
  }
  for (const builtin of PYTHON_BUILTINS) {
    if (matches(builtin.name)) options.push({ label: builtin.name, kind: "builtin", detail: ` ${builtin.detail}`, info: builtin.info, boost: 8, locked: false, ...callInsert(builtin.name, true, nextChar) });
  }
  for (const keyword of PYTHON_KEYWORDS) {
    if (matches(keyword)) options.push({ label: keyword, kind: "keyword", detail: " keyword", info: `Python keyword: ${keyword}`, boost: 0, locked: false, insert: keyword, cursor: keyword.length });
  }
  if (options.length === 0) return null;

  // Inside a Game API call, prefer what that parameter accepts (move( -> directions, plant( -> Entities).
  const call = enclosingCall(prefix.slice(0, wordStart));
  const param = call ? apis.find(api => api.name === call.callee)?.params[call.argIndex] : undefined;
  const wanted = param ? PARAM_BOOST[param.type] : undefined;
  const ranked = wanted ? options.map(option => wanted(option, manifest) ? { ...option, boost: option.boost + 50 } : option) : options;
  return { from, options: [...ranked].sort((a, b) => b.boost - a.boost || a.label.localeCompare(b.label)) };
}
