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
    hits = KeywordKnowledgeBase(docs).search("điều kiện bonus Power sunflower", top_k=2)
    assert hits
    assert hits[0].source == "farm-entities.ts"


def test_alias_search_maps_vietnamese_game_terms():
    docs = [
        KnowledgeDocument("farm-state.ts", "Cactus", "Cactus size chain harvest and cactus sorting.", "source-code"),
        KnowledgeDocument("api.ts", "Movement", "move direction north south east west.", "source-code"),
    ]
    kb = KeywordKnowledgeBase(docs)
    assert kb.search("xương rồng", top_k=1)[0].source == "farm-state.ts"


def test_multiword_aliases_are_tokenized_before_scoring():
    docs = [
        KnowledgeDocument("pumpkin.ts", "Pumpkin grouping", "Adjacent ripe pumpkins form a giant pumpkin.", "source-code"),
        KnowledgeDocument("runtime.ts", "Runtime", "Python worker execution.", "source-code"),
    ]
    hits = KeywordKnowledgeBase(docs).search("bí ngô khổng lồ", top_k=1)
    assert hits
    assert hits[0].source == "pumpkin.ts"


def test_water_growth_query_finds_wiki_reference():
    docs = [
        KnowledgeDocument(
            "backend/knowledge-base/wiki/plants-and-growth.md",
            "Watering",
            "Water level changes plant growth speed from 1x to 5x. Watering makes plants grow faster.",
            "wiki-reference",
        ),
        KnowledgeDocument(
            "apps/web/src/game-core/farm/farm-state.ts",
            "Farm state",
            "Water is applied to the farm and growth is updated every tick.",
            "source-code",
        ),
    ]
    hits = KeywordKnowledgeBase(docs).search("Tưới nước làm cây lớn nhanh hơn bao nhiêu lần?", top_k=5)
    assert any(hit.source.endswith("plants-and-growth.md") for hit in hits)


def test_python_import_query_prefers_research_policy_over_runtime():
    docs = [
        KnowledgeDocument(
            "apps/web/src/game-core/progression/research-tree.ts",
            "Import",
            "Import lesson placeholder. Importing modules is disabled in Verdant; use the Game API instead.",
            "source-code",
        ),
        KnowledgeDocument(
            "apps/web/src/game-core/runtime/python-bootstrap.ts",
            "Python runtime",
            "Initialize the Python interpreter with Pyodide and execute user code.",
            "source-code",
        ),
    ]
    hits = KeywordKnowledgeBase(docs).search("Verdant có cho import module Python không?", top_k=2)
    assert hits
    assert hits[0].source.endswith("research-tree.ts")


def test_unknown_query_is_rejected_when_only_one_generic_term_matches():
    docs = [
        KnowledgeDocument(
            "apps/web/src/game-core/drone/drone-manager.ts",
            "Drone manager",
            "Manage drone lifecycle, status and tasks.",
            "source-code",
        ),
        KnowledgeDocument(
            "apps/web/src/game-core/farm/farm-state.ts",
            "Farm state",
            "Update plants and farm state.",
            "source-code",
        ),
    ]
    assert KeywordKnowledgeBase(docs).search(
        "Làm sao dùng dragon teleport để dịch chuyển drone?", top_k=5
    ) == []


def test_duplicate_chunks_and_repeated_sources_do_not_fill_top_k():
    docs = [
        KnowledgeDocument("farm-state.ts", "Cactus state", "Cactus harvest chain and size sorting.", "source-code"),
        KnowledgeDocument("farm-state.ts", "Cactus state duplicate", "Cactus harvest chain and size sorting.", "source-code"),
        KnowledgeDocument("farm-state.ts", "Cactus growth", "Cactus size and cactus harvest behavior.", "source-code"),
        KnowledgeDocument("farm-entities.ts", "Cactus definitions", "Cactus sizes range from 0 to 9.", "source-code"),
    ]
    hits = KeywordKnowledgeBase(docs, max_per_source=2).search(
        "Cactus size and harvest rules", top_k=5
    )
    assert len([hit for hit in hits if hit.source == "farm-state.ts"]) <= 2
    assert any(hit.source == "farm-entities.ts" for hit in hits)


def test_vietnamese_dich_chuyen_phrase_maps_to_movement():
    docs = [
        KnowledgeDocument("api.ts", "Movement API", "The move action changes the drone position.", "source-code"),
        KnowledgeDocument("items.ts", "Inventory", "Water and fertilizer item identifiers.", "source-code"),
    ]
    hits = KeywordKnowledgeBase(docs).search("dịch chuyển", top_k=1)
    assert hits
    assert hits[0].source == "api.ts"


def test_minimum_relevance_score_is_configurable():
    docs = [KnowledgeDocument("cactus.ts", "Cactus", "Cactus sizes range from 0 to 9.", "source-code")]
    assert KeywordKnowledgeBase(docs, min_score=100).search("cactus") == []


def test_single_term_exact_lookup_remains_supported():
    docs = [KnowledgeDocument("cactus.ts", "Cactus", "Cactus sizes range from 0 to 9.", "source-code")]
    assert KeywordKnowledgeBase(docs).search("cactus")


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
