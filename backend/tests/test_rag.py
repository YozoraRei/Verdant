from app.rag.keyword_search import KnowledgeDocument, KeywordKnowledgeBase, tokenize


def test_tokenize_handles_vietnamese_accents_and_camel_case():
    assert "nuoc" in tokenize("Nước")
    assert "farm" in tokenize("FarmState")


def test_keyword_search_returns_relevant_source_first():
    docs = [
        KnowledgeDocument("farm-entities.ts", "Sunflower bonus", "At least 10 sunflowers and 8x Power bonus.", "source-code"),
        KnowledgeDocument("items.ts", "Inventory", "Water and fertilizer item identifiers.", "source-code"),
        KnowledgeDocument("runtime.ts", "Python runtime", "Pyodide worker execution.", "source-code"),
    ]
    kb = KeywordKnowledgeBase(docs)
    hits = kb.search("điều kiện bonus Power sunflower", top_k=2)
    assert hits
    assert hits[0].source == "farm-entities.ts"


def test_alias_search_maps_vietnamese_game_terms():
    docs = [
        KnowledgeDocument("farm-state.ts", "Cactus", "Cactus size chain harvest and cactus sorting.", "source-code"),
        KnowledgeDocument("api.ts", "Movement", "move direction north south east west.", "source-code"),
    ]
    kb = KeywordKnowledgeBase(docs)
    assert kb.search("xương rồng", top_k=1)[0].source == "farm-state.ts"


def test_empty_query_returns_no_hits():
    kb = KeywordKnowledgeBase([KnowledgeDocument("a.md", "A", "some text", "wiki")])
    assert kb.search("   ") == []


def test_context_builder_returns_sources_and_explicit_no_result_message():
    kb = KeywordKnowledgeBase([KnowledgeDocument("a.md", "A", "reference body", "wiki")])
    context, hits = kb.build_context("reference")
    assert hits and "Source: a.md" in context
    empty_context, empty_hits = kb.build_context("teleport dragon")
    assert empty_hits == []
    assert "Do not invent" in empty_context
