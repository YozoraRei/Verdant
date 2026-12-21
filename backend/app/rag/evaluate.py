from __future__ import annotations

import json
from pathlib import Path

from app.rag.keyword_search import KeywordKnowledgeBase

ROOT = Path(__file__).resolve().parents[2]
DATASET = ROOT / "knowledge-base" / "rag-test-questions.json"

def main() -> int:
    dataset = json.loads(DATASET.read_text(encoding="utf-8"))
    kb = KeywordKnowledgeBase()
    passed = 0
    for case in dataset["cases"]:
        hits = kb.search(case["query"], top_k=5)
        sources = [hit.source for hit in hits]
        expected = case.get("expected_source_contains")
        source_ok = (expected is None or any(expected in source for source in sources))
        if case.get("expect_no_results"):
            source_ok = source_ok and not hits
        terms = " ".join(hit.title + " " + hit.content for hit in hits).casefold()
        terms_ok = all(term.casefold() in terms for term in case.get("must_include", []))
        ok = source_ok and terms_ok
        passed += int(ok)
        top = sources[0] if sources else "(no result)"
        print(f'{"PASS" if ok else "FAIL"} {case["id"]}: top={top}')
        if not ok:
            print(f"  expected source: {expected}; returned: {sources}")
    total = len(dataset["cases"])
    print(f"RAG retrieval: {passed}/{total} passed ({passed / max(total, 1):.0%})")
    return 0 if passed == total else 1

if __name__ == "__main__":
    raise SystemExit(main())
