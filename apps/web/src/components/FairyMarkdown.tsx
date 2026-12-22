import { Fragment, createElement, type ReactNode } from "react";

function renderInline(source: string, keyPrefix: string): ReactNode[] {
  const pattern = /(`[^`]+?`|\*\*.+?\*\*|__.+?__|\*[^*\n]+?\*|_[^_\n]+?_)/g;
  const output: ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(source)) !== null) {
    if (match.index > cursor) output.push(source.slice(cursor, match.index));
    const token = match[0];
    const key = keyPrefix + "-" + index++;
    if (token.startsWith("`")) output.push(createElement("code", { className: "fairy-markdown__inline-code", key }, token.slice(1, -1)));
    else if (token.startsWith("**") || token.startsWith("__")) output.push(createElement("strong", { key }, token.slice(2, -2)));
    else output.push(createElement("em", { key }, token.slice(1, -1)));
    cursor = match.index + token.length;
  }
  if (cursor < source.length) output.push(source.slice(cursor));
  return output;
}

function renderBlocks(source: string, prefix: string): ReactNode[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const nodes: ReactNode[] = [];
  let i = 0;
  let keyIndex = 0;
  const key = () => prefix + "-" + keyIndex++;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    const fence = line.match(/^\s{0,3}```\s*([\w+-]*)\s*$/);
    if (fence) {
      const language = fence[1] || "text";
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^\s{0,3}```\s*$/.test(lines[i])) code.push(lines[i++]);
      if (i < lines.length) i++;
      nodes.push(createElement("pre", { className: "fairy-markdown__code-block", key: key() },
        createElement("code", { className: "language-" + language }, code.join("\n"))));
      continue;
    }

    const heading = line.match(/^\s{0,3}(#{1,3})\s+(.+?)\s*#*$/);
    if (heading) {
      const level = heading[1].length;
      nodes.push(createElement("h" + level, { className: "fairy-markdown__heading", key: key() }, ...renderInline(heading[2], key())));
      i++;
      continue;
    }

    if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      nodes.push(createElement("hr", { className: "fairy-markdown__rule", key: key() }));
      i++;
      continue;
    }

    const listMatch = line.match(/^(\s*)([-*+] |\d+[.)] )(.+)$/);
    if (listMatch) {
      const ordered = /^\d/.test(listMatch[2]);
      const baseIndent = listMatch[1].length;
      const tag = ordered ? "ol" : "ul";
      const items: ReactNode[] = [];
      while (i < lines.length) {
        const current = lines[i].match(/^(\s*)([-*+] |\d+[.)] )(.+)$/);
        if (!current || current[1].length !== baseIndent || /^\d/.test(current[2]) !== ordered) break;
        const itemLines = [current[3]];
        i++;
        while (i < lines.length) {
          const next = lines[i];
          if (!next.trim()) {
            if (i + 1 < lines.length && /^\s{2,}\S/.test(lines[i + 1])) { itemLines.push(""); i++; continue; }
            break;
          }
          const nextList = next.match(/^(\s*)([-*+] |\d+[.)] )/);
          if (nextList && nextList[1].length <= baseIndent) break;
          if (/^\s{2,}/.test(next)) { itemLines.push(next.replace(/^\s{2}/, "")); i++; continue; }
          break;
        }
        items.push(createElement("li", { className: "fairy-markdown__list-item", key: key() },
          renderBlocks(itemLines.join("\n"), key())));
        if (i < lines.length && !lines[i].trim()) i++;
      }
      nodes.push(createElement(tag, { className: "fairy-markdown__list", key: key() }, items));
      continue;
    }

    if (/^\s{0,3}>\s?/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) quote.push(lines[i++].replace(/^\s{0,3}>\s?/, ""));
      nodes.push(createElement("blockquote", { className: "fairy-markdown__quote", key: key() },
        renderBlocks(quote.join("\n"), key())));
      continue;
    }

    const paragraph = [line.trim()];
    i++;
    while (i < lines.length && lines[i].trim() && !/^\s{0,3}(```|#{1,3}\s|>|[-*+] |\d+[.)] )/.test(lines[i])) {
      paragraph.push(lines[i].trim());
      i++;
    }
    nodes.push(createElement("p", { className: "fairy-markdown__paragraph", key: key() },
      ...renderInline(paragraph.join(" "), key())));
  }
  return nodes;
}

export default function FairyMarkdown({ content }: { content: string }) {
  return createElement(Fragment, null, ...renderBlocks(content, "fairy-md"));
}
