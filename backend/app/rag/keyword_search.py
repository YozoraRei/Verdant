from __future__ import annotations

import math
import re
import unicodedata
from dataclasses import dataclass
from typing import Iterable

from app.rag.sources import KnowledgeDocument, load_knowledge_documents

TOKEN_RE = re.compile(r"[a-z0-9_]+", re.IGNORECASE)
CAMEL_RE = re.compile(r"([a-z0-9])([A-Z])")

# Explicit Vietnamese/English vocabulary bridge. Alias values are tokenized
# before scoring so multi-word aliases match the document token stream.
ALIASES: dict[str, tuple[str, ...]] = {
    "cay": ("tree", "bush", "plant", "cactus", "sunflower"),
    "trong": ("plant", "planting", "crop"),
    "thu": ("harvest",),
    "hoach": ("harvest",),
    "thu_hoach": ("harvest", "harvesting", "can_harvest"),
    "nuoc": ("water", "watering", "get_water"),
    "tuoi": ("water", "watering", "fertilizer"),
    "lon": ("grow", "growth", "larger"),
    "nhanh": ("faster", "speed", "growth rate"),
    "bao_nhieu": ("how many", "range", "minimum", "maximum"),
    "bao_nhieu_lan": ("multiplier", "times", "growth rate", "x"),
    "lan": ("times", "multiplier"),
    "size": ("sizes",),
    "sizes": ("size",),
    "harvest": ("harvesting", "harvested"),
    "rule": ("rules",),
    "rules": ("rule",),
    "kich_thuoc": ("size", "minimum", "maximum"),
    "quy_tac": ("rule", "chain", "sorted"),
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
    "toa_do": ("position", "coordinates", "get_pos_x", "get_pos_y"),
    "di_chuyen": ("move", "can_move", "direction"),
    "dich_chuyen": ("teleport", "move", "movement"),
    "nhieu_drone": ("multiple drones", "spawn_drone", "num_drones"),
    "song_song": ("parallel", "spawn_drone", "cooperative scheduler"),
    "python": ("python", "runtime", "pyodide"),
    "import": ("module", "modules"),
    "module": ("import", "modules"),
    "autocomplete": ("vocabulary", "completion", "editor"),
}

STOPWORDS = {
    "a", "an", "and", "are", "can", "does", "for", "from", "how", "in",
    "is", "it", "of", "the", "to", "what", "when", "where", "which",
    "with", "you", "your",
    "ban", "bao", "co", "dang", "de", "do", "duoc", "gi", "ho", "hon",
    "khong", "la", "lam", "minh", "mot", "nao", "o", "sao", "tai", "theo",
    "tu", "va", "ve", "vay",
}


@dataclass(frozen=True)
class SearchHit:
    source: str
    title: str
    content: str
    score: float
    category: str
    url: str | None = None
    matched_concepts: int = 0
    query_concepts: int = 0

    @property
    def query_coverage(self) -> float:
        return self.matched_concepts / self.query_concepts if self.query_concepts else 0.0


def _fold(text: str) -> str:
    text = unicodedata.normalize("NFKD", text.casefold())
    return "".join(ch for ch in text if not unicodedata.combining(ch))


def tokenize(text: str) -> list[str]:
    text = CAMEL_RE.sub(r"\1 \2", text)
    folded = _fold(text)
    return [token for token in TOKEN_RE.findall(folded) if len(token) > 1 or token.isdigit()]


def _phrase_aliases(query: str) -> list[tuple[str, ...]]:
    normalized = " ".join(tokenize(query))
    phrases: list[tuple[str, ...]] = []
    consumed: set[str] = set()
    for alias in sorted(ALIASES, key=lambda item: len(item.split("_")), reverse=True):
        phrase = tuple(alias.split("_"))
        if len(phrase) > 1 and not consumed.intersection(phrase):
            pattern = r"(?<![a-z0-9])" + r"\\s+".join(map(re.escape, phrase)) + r"(?![a-z0-9])"
            if re.search(pattern, normalized):
                phrases.append(phrase)
                consumed.update(phrase)
    return phrases

def _expanded_query(query: str) -> list[str]:
    tokens = tokenize(query)
    expanded = list(tokens)
    for token in tokens:
        for alias in ALIASES.get(token, ()):
            expanded.extend(tokenize(alias))
    for phrase in _phrase_aliases(query):
        for alias in ALIASES.get("_".join(phrase), ()):
            expanded.extend(tokenize(alias))
    return list(dict.fromkeys(term for term in expanded if term and term not in STOPWORDS))


def _query_concept_groups(query: str) -> list[set[str]]:
    tokens = tokenize(query)
    consumed: set[str] = set()
    groups: list[set[str]] = []
    for phrase in _phrase_aliases(query):
        consumed.update(phrase)
        candidates = set(phrase)
        for alias in ALIASES.get("_".join(phrase), ()):
            candidates.update(tokenize(alias))
        groups.append(candidates)

    for token in tokens:
        if token in consumed or token in STOPWORDS:
            continue
        candidates = {token}
        for alias in ALIASES.get(token, ()):
            candidates.update(tokenize(alias))
        groups.append(candidates)
    return groups


def _score(
    query_terms: list[str],
    document: KnowledgeDocument,
    df: dict[str, int],
    total_docs: int,
    avg_len: float,
) -> float:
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
    return score


class KeywordKnowledgeBase:
    def __init__(
        self,
        documents: Iterable[KnowledgeDocument] | None = None,
        *,
        min_score: float = 0.15,
        max_per_source: int = 2,
    ):
        self.documents = list(documents) if documents is not None else load_knowledge_documents()
        try:
            parsed_min_score = float(min_score)
        except (TypeError, ValueError):
            parsed_min_score = 0.15
        self.min_score = parsed_min_score if math.isfinite(parsed_min_score) and parsed_min_score >= 0 else 0.15
        self.max_per_source = max(1, int(max_per_source))

    def search(self, query: str, top_k: int = 5) -> list[SearchHit]:
        if not query.strip() or not self.documents:
            return []
        query_terms = _expanded_query(query)
        concept_groups = _query_concept_groups(query)
        if not query_terms or not concept_groups:
            return []

        tokenized = [
            set(tokenize(doc.title + " " + doc.source + " " + doc.content))
            for doc in self.documents
        ]
        df = {term: sum(term in tokens for tokens in tokenized) for term in set(query_terms)}
        avg_len = sum(len(tokenize(doc.content)) for doc in self.documents) / len(self.documents)

        ranked: list[SearchHit] = []
        seen_content: set[tuple[str, str]] = set()
        for doc, document_tokens in zip(self.documents, tokenized):
            score = _score(query_terms, doc, df, len(self.documents), avg_len)
            matched_concepts = sum(bool(group & document_tokens) for group in concept_groups)
            query_concepts = len(concept_groups)

            # Prevent one generic overlap (e.g. "drone") from making an
            # unrelated question appear answerable. Keep exact single-term lookup.
            enough_concepts = matched_concepts >= 2 or (
                query_concepts == 1 and matched_concepts == 1
            )
            if score < self.min_score or not enough_concepts:
                continue

            fingerprint = (doc.source, " ".join(tokenize(doc.content)))
            if fingerprint in seen_content:
                continue
            seen_content.add(fingerprint)
            ranked.append(SearchHit(
                doc.source, doc.title, doc.content, round(score, 4),
                doc.category, doc.url, matched_concepts, query_concepts,
            ))

        ranked.sort(
            key=lambda hit: (hit.score, hit.matched_concepts, hit.query_coverage),
            reverse=True,
        )
        selected: list[SearchHit] = []
        source_counts: dict[str, int] = {}
        limit = max(1, min(top_k, 10))
        for hit in ranked:
            count = source_counts.get(hit.source, 0)
            if count >= self.max_per_source:
                continue
            selected.append(hit)
            source_counts[hit.source] = count + 1
            if len(selected) >= limit:
                break
        return selected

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
