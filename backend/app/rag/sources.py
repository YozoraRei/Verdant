from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

@dataclass(frozen=True)
class KnowledgeDocument:
    source: str
    title: str
    content: str
    category: str
    url: str | None = None

BACKEND_DIR = Path(__file__).resolve().parents[2]
PROJECT_ROOT = BACKEND_DIR.parent
KNOWLEDGE_DIR = BACKEND_DIR / "knowledge-base"

# Deliberate allowlist: index gameplay/API/editor/runtime implementation, not arbitrary
# project files, secrets, build output, player data, or generated assets.
CODE_SOURCES = (
    "apps/web/src/game-core/api/definitions.ts",
    "apps/web/src/game-core/api/api-types.ts",
    "apps/web/src/game-core/api/registry.ts",
    "apps/web/src/game-core/farm/farm-entities.ts",
    "apps/web/src/game-core/farm/items.ts",
    "apps/web/src/game-core/farm/farm-state.ts",
    "apps/web/src/game-core/farm/ticks.ts",
    "apps/web/src/game-core/drone/drone-manager.ts",
    "apps/web/src/game-core/drone/drone-controller.ts",
    "apps/web/src/game-core/progression/research-tree.ts",
    "apps/web/src/game-core/runtime/python-bootstrap.ts",
    "apps/web/src/game-core/runtime/cooperative-scheduler.ts",
    "apps/web/src/game-core/runtime/python-runtime-protocol.ts",
    "apps/web/src/game-core/runtime/python-runtime-controller.ts",
    "apps/web/src/editor/python-vocabulary.ts",
    "apps/web/src/editor/completion-engine.ts",
    "apps/web/src/editor/python-vocabulary.test.ts",
    "Legacy/docs/references/tfwr-verification.md",
)

def _split_source(path: str, text: str, chunk_lines: int = 90, overlap: int = 18) -> list[KnowledgeDocument]:
    lines = text.splitlines()
    chunks: list[KnowledgeDocument] = []
    start = 0
    while start < len(lines):
        end = min(len(lines), start + chunk_lines)
        segment = "\n".join(lines[start:end]).strip()
        if segment:
            # Capture the nearest declaration/comment as a useful chunk title.
            heading = next((line.strip(" /*#\t")[:100] for line in lines[start:min(end, start + 16)]
                            if line.strip().startswith(("//", "/*", "*", "export ", "class ", "function ", "def "))), "")
            title = f"{Path(path).name} — {heading or f'lines {start + 1}-{end}'}"
            chunks.append(KnowledgeDocument(path, title, f"Lines {start + 1}-{end}\n{segment}", "source-code"))
        if end == len(lines):
            break
        start = max(start + 1, end - overlap)
    return chunks

def _split_markdown(path: Path, relative: str) -> list[KnowledgeDocument]:
    text = path.read_text(encoding="utf-8")
    chunks: list[KnowledgeDocument] = []
    current_title = relative
    current: list[str] = []
    for line in text.splitlines():
        if line.startswith("#"):
            if current:
                chunks.append(KnowledgeDocument(relative, current_title, "\n".join(current).strip(), "wiki-reference"))
            current_title = line.lstrip("# ").strip() or relative
            current = [line]
        else:
            current.append(line)
    if current:
        chunks.append(KnowledgeDocument(relative, current_title, "\n".join(current).strip(), "wiki-reference"))
    return chunks

def load_knowledge_documents() -> list[KnowledgeDocument]:
    documents: list[KnowledgeDocument] = []
    for relative in CODE_SOURCES:
        path = PROJECT_ROOT / relative
        if path.is_file():
            documents.extend(_split_source(relative, path.read_text(encoding="utf-8")))
    wiki_dir = KNOWLEDGE_DIR / "wiki"
    if wiki_dir.is_dir():
        for path in sorted(wiki_dir.rglob("*.md")):
            relative = path.relative_to(PROJECT_ROOT).as_posix()
            docs = _split_markdown(path, relative)
            url = None
            for line in path.read_text(encoding="utf-8").splitlines()[:12]:
                if line.startswith("Source URL:"):
                    url = line.partition(":")[2].strip()
                    break
            documents.extend(KnowledgeDocument(d.source, d.title, d.content, d.category, url) for d in docs)
    return documents
