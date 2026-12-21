from __future__ import annotations

import math
import re
import unicodedata
from pathlib import Path
from typing import Iterable

from app.rag.sources import KnowledgeDocument, load_knowledge_documents

TOKEN_RE = re.compile(r"[a-z0-9_]+", re.IGNORECASE)
CAMEL_RE = re.compile(r"([a-z0-9])([A-Z])")

# Small, explicit vocabulary bridge for common Vietnamese/English game terms.
ALIASES: dict[str, tuple[str, ...]] = {
    "cay": ("tree", "bush", "plant", "cactus", "sunflower"),
    "trong": ("plant", "planting", "crop"),
    "thuhoach": ("harvest", "can_harvest"),
    "nuoc": ("water", "watering", "get_water"),
    "tuoi": ("water", "watering", "fertilizer"),
    "rua": ("drone",),
    "maybay": ("drone",),
    "ong": ("drone",),
    "ruong": ("farm", "world", "tile"),
    "dat": ("ground", "soil", "grassland"),
    "datnuoc": ("water", "ground"),
    "bi": ("pumpkin",),
    "bi_ngo": ("pumpkin", "giant pumpkin"),
    "xuong_rong": ("cactus",),
    "hoa_huong_duong": ("sunflower",),
    "da_xuong_rong": ("cactus",),
    "ma": ("maze", "hedge"),
    "kho_bau": ("treasure", "gold"),
    "nghien_cuu": ("research", "unlock"),
    "mo_khoa": ("unlock", "research"),
    "dong_thoi": ("ticks", "timing", "scheduler"),
    "tick": ("ticks", "world_ticks", "execution"),
    "vitri": ("position", "get_pos_x", "get_pos_y"),
    "di_chuyen": ("move", "can_move", "direction"),
    "nhieu_drone": ("multiple drones", "spawn_drone", "num_drones"),
    "song_song": ("parallel", "spawn_drone", "cooperative scheduler"),
    "python": ("python", "runtime", "pyodide"),
    "autocomplete": ("vocabulary", "completion", "editor"),
}

from dataclasses import dataclass

@dataclass(frozen=True)
class SearchHit:
    source: str
    title: str
    content: str
    score: float
    category: str
    url: str | None = None

def _fold(text: str) -> str:
    text = unicodedata.normalize("NFKD", text.casefold())
    return "".join(ch for ch in text if not unicodedata.combining(ch))

def tokenize(text: str) -> list[str]:
    text = CAMEL_RE.sub(r"\1 \2", text)
    folded = _fold(text)
    return [token for token in TOKEN_RE.findall(folded) if len(token) > 1 or token.isdigit()]

def _expanded_query(query: str) -> list[str]:
    tokens = tokenize(query)
    expanded = list(tokens)
    for token in tokens:
        expanded.extend(ALIASES.get(token, ()))
    folded_query = _fold(query).replace("_", " ")
    for alias, values in ALIASES.items():
        if " " in alias.replace("_", " ") and alias.replace("_", " ") in folded_query:
            expanded.extend(values)
    # Keep order while removing duplicates.
    return list(dict.fromkeys(term for term in expanded if term))

def _score(query_terms: list[str], document: KnowledgeDocument, df: dict[str, int], total_docs: int, avg_len: float) -> float:
    terms = tokenize(document.title + " " + document.source + " " + document.content)
    if not terms:
        return 0.0
    frequencies: dict[str, int] = {}
    for term in terms:
        frequencies[term] = frequencies.get(term, 0) + 1
    title_terms = set(tokenize(document.title + " " + document.source))
    score = 0.0
    length_norm = 1.2 * (0.25 + 0.75 * len(terms) / max(avg_len, 1.0))
    for term in set(query_terms):
        frequency = frequencies.get(term, 0)
        if not frequency:
            continue
        inverse = math.log(1 + (total_docs - df.get(term, 0) + 0.5) / (df.get(term, 0) + 0.5))
        bm25 = inverse * (frequency * 2.2) / (frequency + length_norm)
        score += bm25 * (2.0 if term in title_terms else 1.0)
    folded_query = _fold(" ".join(query_terms))
    if len(folded_query) > 5 and folded_query in _fold(document.title + " " + document.content):
        score += 1.5
    return score

class KeywordKnowledgeBase:
    def __init__(self, documents: Iterable[KnowledgeDocument] | None = None):
        self.documents = list(documents) if documents is not None else load_knowledge_documents()

    def search(self, query: str, top_k: int = 5) -> list[SearchHit]:
        if not query.strip():
            return []
        query_terms = _expanded_query(query)
        if not query_terms or not self.documents:
            return []
        tokenized = [set(tokenize(doc.title + " " + doc.source + " " + doc.content)) for doc in self.documents]
        df = {term: sum(term in tokens for tokens in tokenized) for term in set(query_terms)}
        avg_len = sum(len(tokenize(doc.content)) for doc in self.documents) / len(self.documents)
        ranked = []
        for doc in self.documents:
            score = _score(query_terms, doc, df, len(self.documents), avg_len)
            if score > 0:
                ranked.append(SearchHit(doc.source, doc.title, doc.content, round(score, 4), doc.category, doc.url))
        ranked.sort(key=lambda hit: hit.score, reverse=True)
        return ranked[:max(1, min(top_k, 10))]

    def build_context(self, query: str, top_k: int = 5, max_chars: int = 12000) -> tuple[str, list[SearchHit]]:
        hits = self.search(query, top_k)
        if not hits:
            return "No relevant knowledge-base document was found for this question. Do not invent Verdant-specific facts; ask a clarifying question or state that the available documentation does not cover it.", []
        blocks = []
        used = 0
        for index, hit in enumerate(hits, 1):
            source_line = f"Source: {hit.source}" + (f" | Reference: {hit.url}" if hit.url else "")
            block = f"[{index}] {hit.title}\n{source_line}\n{hit.content.strip()}"
            remaining = max_chars - used
            if remaining <= 0:
                break
            if len(block) > remaining:
                block = block[:remaining]
            blocks.append(block)
            used += len(block)
        return "\n\n---\n\n".join(blocks), hits
