from __future__ import annotations

import json
import os
from pathlib import Path

from dotenv import load_dotenv

from app.rag.keyword_search import KeywordKnowledgeBase

ROOT = Path(__file__).resolve().parents[2]
DATASET = ROOT / "knowledge-base" / "rag-test-questions.json"


def main() -> int:
    load_dotenv(ROOT / ".env")
    dataset = json.loads(DATASET.read_text(encoding="utf-8"))
    options = {}
    if os.getenv("RAG_MIN_SCORE"):
        try:
            options["min_score"] = float(os.environ["RAG_MIN_SCORE"])
        except ValueError:
            print("Warning: invalid RAG_MIN_SCORE; using rag-config.json default.")
    if os.getenv("RAG_MIN_QUERY_COVERAGE"):
        try:
            options["min_query_coverage"] = float(os.environ["RAG_MIN_QUERY_COVERAGE"])
        except ValueError:
            print("Warning: invalid RAG_MIN_QUERY_COVERAGE; using rag-config.json default.")
    kb = KeywordKnowledgeBase(**options)
    passed = 0
    expected_cases = 0
    expected_source_hits = 0
    reciprocal_rank_sum = 0.0
    top_coverage_sum = 0.0
    top_coverage_count = 0
    no_hit_cases = 0
    no_hit_correct = 0

    for case in dataset["cases"]:
        hits = kb.search(case["query"], top_k=5)
        sources = [hit.source for hit in hits]
        expected = case.get("expected_source_contains")
        if expected is not None:
            expected_cases += 1
            source_rank = next((index for index, source in enumerate(sources, 1) if expected in source), None)
            source_ok = source_rank is not None
            expected_source_hits += int(source_ok)
            reciprocal_rank_sum += 1 / source_rank if source_rank else 0.0
        else:
            source_ok = True

        if case.get("expect_no_results"):
            no_hit_cases += 1
            no_hit_ok = not hits
            no_hit_correct += int(no_hit_ok)
            source_ok = source_ok and no_hit_ok

        terms = " ".join(hit.title + " " + hit.content for hit in hits).casefold()
        terms_ok = all(term.casefold() in terms for term in case.get("must_include", []))
        ok = source_ok and terms_ok
        passed += int(ok)
        if hits:
            top_coverage_sum += hits[0].query_coverage
            top_coverage_count += 1
        top = (
            f"{hits[0].source} (score={hits[0].score:.4f}, "
            f"coverage={hits[0].matched_concepts}/{hits[0].query_concepts})"
            if hits else "(no result)"
        )
        print(f'{"PASS" if ok else "FAIL"} {case["id"]}: top={top}')
        if not ok:
            print(f"  expected source: {expected}; returned: {sources}")
            if hits:
                print("  ranked: " + ", ".join(
                    f"{hit.source}={hit.score:.4f}[{hit.matched_concepts}/{hit.query_concepts}]"
                    for hit in hits
                ))

    total = len(dataset["cases"])
    print(f"RAG retrieval: {passed}/{total} passed ({passed / max(total, 1):.0%})")
    if expected_cases:
        print(f"Expected-source Recall@5: {expected_source_hits}/{expected_cases} ({expected_source_hits / expected_cases:.0%})")
        print(f"MRR@5: {reciprocal_rank_sum / expected_cases:.3f}")
    if no_hit_cases:
        print(f"No-hit accuracy: {no_hit_correct}/{no_hit_cases} ({no_hit_correct / no_hit_cases:.0%})")
    if top_coverage_count:
        print(f"Mean top-result query coverage: {top_coverage_sum / top_coverage_count:.0%}")
    return 0 if passed == total else 1


if __name__ == "__main__":
    raise SystemExit(main())
