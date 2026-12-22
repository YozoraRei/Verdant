from __future__ import annotations

import json
import math
import re
import unicodedata
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

from app.rag.sources import KnowledgeDocument, load_knowledge_documents

TOKEN_RE = re.compile(r"[a-z0-9_]+", re.IGNORECASE)
CAMEL_RE = re.compile(r"([a-z0-9])([A-Z])")
CONFIG_PATH = Path(__file__).resolve().parents[2] / "knowledge-base" / "rag-config.json"

DEFAULT_CONFIG = {
    "retrieval": {"min_score": 0.15, "min_query_coverage": 0.5, "max_per_source": 2, "top_k": 5},
    "aliases": {},
    "stopwords": [],
}


def load_rag_config(path: Path | None = None) -> dict:
    """Load editable retrieval settings; defaults keep the index usable if config is absent."""
    config_path = path or CONFIG_PATH
    try:
        loaded = json.loads(config_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        loaded = {}
    if not isinstance(loaded, dict):
        loaded = {}
    merged = dict(DEFAULT_CONFIG)
    for key in ("retrieval", "aliases", "stopwords", "chunking"):
        if isinstance(loaded.get(key), dict) and isinstance(merged.get(key), dict):
            merged[key] = {**merged[key], **loaded[key]}
        elif key in loaded:
            merged[key] = loaded[key]
    if not isinstance(merged.get("aliases"), dict):
        merged["aliases"] = {}
    if not isinstance(merged.get("stopwords"), list):
        merged["stopwords"] = []
    if not isinstance(merged.get("chunking"), dict):
        merged["chunking"] = {}
    return merged


_CONFIG = load_rag_config()


def _fold(text: str) -> str:
    text = text.casefold().replace("đ", "d")
    text = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in text if not unicodedata.combining(ch))


def _normalize_token(token: str) -> str:
    # Small deterministic plural normalization; avoid short function words
    # (does/this) and common invariant endings (status/analysis).
    if len(token) > 4 and token.endswith("ies"):
        return token[:-3] + "y"
    if len(token) > 4 and token.endswith("s") and not token.endswith(("ss", "us", "is")):
        return token[:-1]
    return token


def tokenize(text: str) -> list[str]:
    text = _fold(CAMEL_RE.sub(r"\1 \2", text))
    return [
        _normalize_token(token)
        for token in TOKEN_RE.findall(text)
        if len(token) > 1 or token.isdigit()
    ]


def _normalized_aliases(config: dict) -> list[tuple[tuple[str, ...], tuple[str, ...]]]:
    aliases = []
    for phrase, expansions in config.get("aliases", {}).items():
        key = tuple(tokenize(str(phrase)))
        values = tuple(dict.fromkeys(term for value in expansions for term in tokenize(str(value))))
        if key and values:
            aliases.append((key, values))
    return sorted(aliases, key=lambda item: len(item[0]), reverse=True)


def _query_analysis(query: str, config: dict) -> tuple[dict[str, float], list[set[str]]]:
    tokens = tokenize(query)
    aliases = _normalized_aliases(config)
    stopwords = {token for word in config.get("stopwords", []) for token in tokenize(str(word))}
    weights: dict[str, float] = {}
    groups: list[set[str]] = []
    consumed: set[int] = set()
    index = 0

    while index < len(tokens):
        if index in consumed:
            index += 1
            continue
        match = next(
            (entry for entry in aliases
             if tokens[index:index + len(entry[0])] == list(entry[0])
             and not any(position in consumed for position in range(index, index + len(entry[0])))),
            None,
        )
        if match:
            phrase, expansions = match
            positions = range(index, index + len(phrase))
            consumed.update(positions)
            group = set(phrase) | set(expansions)
            overlapping = [existing for existing in groups if existing & group]
            for existing in overlapping:
                group.update(existing)
                groups.remove(existing)
            groups.append(group)
            for token in phrase:
                if token not in stopwords:
                    weights[token] = max(weights.get(token, 0.0), 1.0)
            for term in expansions:
                if term not in stopwords:
                    weights[term] = max(weights.get(term, 0.0), 0.45)
            index += len(phrase)
            continue

        token = tokens[index]
        index += 1
        if token in stopwords:
            continue
        group = {token}
        overlapping = [existing for existing in groups if existing & group]
        for existing in overlapping:
            group.update(existing)
            groups.remove(existing)
        groups.append(group)
        weights[token] = max(weights.get(token, 0.0), 1.0)

    # Alias expansion can be one-to-many; avoid counting an alias target as
    # an extra query concept. Concepts represent ideas in the player's query.
    return weights, groups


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


class KeywordKnowledgeBase:
    def __init__(
        self,
        documents: Iterable[KnowledgeDocument] | None = None,
        *,
        min_score: float | None = None,
        min_query_coverage: float | None = None,
        max_per_source: int | None = None,
        config: dict | None = None,
    ):
        self.config = config if config is not None else load_rag_config()
        retrieval = self.config.get("retrieval", {})
        self.documents = list(documents) if documents is not None else load_knowledge_documents()
        try:
            configured_score = float(retrieval.get("min_score", 0.15) if min_score is None else min_score)
        except (TypeError, ValueError):
            configured_score = 0.15
        self.min_score = max(0.0, configured_score) if math.isfinite(configured_score) else 0.15
        try:
            configured_coverage = float(
                retrieval.get("min_query_coverage", 0.5) if min_query_coverage is None else min_query_coverage
            )
        except (TypeError, ValueError):
            configured_coverage = 0.5
        self.min_query_coverage = min(1.0, max(0.0, configured_coverage)) if math.isfinite(configured_coverage) else 0.5
        try:
            configured_source_limit = int(
                retrieval.get("max_per_source", 2) if max_per_source is None else max_per_source
            )
        except (TypeError, ValueError):
            configured_source_limit = 2
        self.max_per_source = max(1, configured_source_limit)

    def search(self, query: str, top_k: int | None = None) -> list[SearchHit]:
        if not query.strip() or not self.documents:
            return []
        query_weights, concept_groups = _query_analysis(query, self.config)
        if not query_weights or not concept_groups:
            return []

        indexed = []
        document_frequency: Counter[str] = Counter()
        lengths = []
        for doc in self.documents:
            body_tokens = tokenize(doc.content)
            title_tokens = tokenize(doc.title + " " + doc.source)
            all_tokens = body_tokens + title_tokens
            frequencies = Counter(all_tokens)
            indexed.append((doc, frequencies, set(all_tokens), len(body_tokens), set(title_tokens)))
            document_frequency.update(set(all_tokens))
            lengths.append(len(body_tokens))
        average_length = sum(lengths) / max(len(lengths), 1)
        total_docs = len(indexed)

        ranked: list[SearchHit] = []
        seen_chunks: set[tuple[str, str]] = set()
        quantitative_query = any(
            group & {"times", "multiplier"} for group in concept_groups
        )
        permission_query = any(
            group & {"permission", "allowed", "allow", "disabled"} for group in concept_groups
        )
        entity_query = any(
            group & {"cactus", "pumpkin", "sunflower", "carrot", "tree", "grass"}
            for group in concept_groups
        )
        verification_query = any(
            group & {"unverified", "verified", "verification", "get_companion"}
            for group in concept_groups
        )
        drone_limit_query = (
            "drone" in query_weights
            and any(group & {"maximum", "max", "limit"} for group in concept_groups)
        )
        for doc, frequencies, document_tokens, body_length, title_tokens in indexed:
            matched = sum(
                bool(group & document_tokens)
                or (
                    quantitative_query
                    and bool(group & {"times", "multiplier"})
                    and any(re.fullmatch(r"\d+x", token) for token in document_tokens)
                )
                for group in concept_groups
            )
            required_matches = 1 if len(concept_groups) == 1 else max(
                2, math.ceil(len(concept_groups) * self.min_query_coverage)
            )
            coverage = matched / len(concept_groups)
            if matched < required_matches or coverage < self.min_query_coverage:
                continue

            length_norm = 1.2 * (0.25 + 0.75 * body_length / max(average_length, 1.0))
            score = 0.0
            for term, weight in query_weights.items():
                frequency = frequencies.get(term, 0)
                if not frequency:
                    continue
                df = document_frequency.get(term, 0)
                inverse = math.log(1 + (total_docs - df + 0.5) / (df + 0.5))
                term_score = inverse * (frequency * 2.2) / (frequency + length_norm)
                score += term_score * weight * (2.0 if term in title_tokens else 1.0)

            has_numeric_multiplier = any(re.fullmatch(r"\d+x", token) for token in document_tokens)
            if quantitative_query and doc.category == "wiki-reference" and has_numeric_multiplier:
                score *= 1.8
            elif permission_query and doc.category == "feature-policy":
                score *= 3.0
            elif permission_query and {"disabled", "import"} <= document_tokens:
                score *= 2.5
            elif (verification_query or drone_limit_query) and doc.category == "verification-reference":
                score *= 1.4
            elif doc.category == "source-code":
                score *= 1.35
            elif doc.category == "verification-reference":
                score *= 0.9

            if entity_query and not quantitative_query and doc.source.endswith("farm-entities.ts"):
                score *= 2.0

            if score < self.min_score:
                continue
            fingerprint = (doc.source, " ".join(tokenize(doc.content)))
            if fingerprint in seen_chunks:
                continue
            seen_chunks.add(fingerprint)
            ranked.append(SearchHit(
                doc.source, doc.title, doc.content, round(score, 4),
                doc.category, doc.url, matched, len(concept_groups),
            ))

        ranked.sort(key=lambda hit: (hit.query_coverage, hit.score, hit.matched_concepts), reverse=True)
        limit = max(1, min(top_k or int(self.config.get("retrieval", {}).get("top_k", 5)), 10))
        selected: list[SearchHit] = []
        source_counts: Counter[str] = Counter()
        for hit in ranked:
            if source_counts[hit.source] >= self.max_per_source:
                continue
            selected.append(hit)
            source_counts[hit.source] += 1
            if len(selected) >= limit:
                break
        return selected

    def build_context(
        self, query: str, top_k: int | None = None, max_chars: int = 12000
    ) -> tuple[str, list[SearchHit]]:
        hits = self.search(query, top_k)
        if not hits:
            return (
                "No relevant knowledge-base document was found for this question. "
                "Do not invent Verdant-specific facts; ask a clarifying question or "
                "state that the available documentation does not cover it.",
                [],
            )
        blocks = []
        used = 0
        for index, hit in enumerate(hits, 1):
            source_line = f"Source: {hit.source}" + (f" | Reference: {hit.url}" if hit.url else "")
            block = f"[{index}] {hit.title}\n{source_line}\n{hit.content.strip()}"
            remaining = max_chars - used
            if remaining <= 0:
                break
            blocks.append(block[:remaining])
            used += min(len(block), remaining)
        return "\n\n---\n\n".join(blocks), hits
