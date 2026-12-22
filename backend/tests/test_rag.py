from app.rag.keyword_search import KnowledgeDocument, KeywordKnowledgeBase, tokenize
from app.rag.sources import _split_markdown


def test_tokenize_handles_vietnamese_accents_d_and_camel_case():
    tokens = tokenize("Nước, đường đi và FarmState")
    assert "nuoc" in tokens
    assert "duong" in tokens
    assert "farm" in tokens and "state" in tokens
    assert "plant" in tokenize("plants")
    assert "module" in tokenize("modules")


def test_markdown_chunk_title_keeps_parent_heading_context(tmp_path):
    path = tmp_path / "plants-and-growth.md"
    path.write_text("# TFWR plants and growth reference\\n\\n## Watering\\nWatering affects plant growth speed.", encoding="utf-8")
    chunks = _split_markdown(path, "backend/knowledge-base/wiki/plants-and-growth.md")
    watering = next(chunk for chunk in chunks if "Watering" in chunk.title)
    assert "plants and growth reference" in watering.title.casefold()


def test_keyword_search_returns_relevant_source_first():
    docs = [
        KnowledgeDocument("farm-entities.ts", "Sunflower bonus", "At least 10 sunflowers and 8x Power bonus.", "source-code"),
        KnowledgeDocument("items.ts", "Inventory", "Water and fertilizer item identifiers.", "source-code"),
        KnowledgeDocument("runtime.ts", "Python runtime", "Pyodide worker execution.", "source-code"),
    ]
    hits = KeywordKnowledgeBase(docs).search("điều kiện bonus Power sunflower", top_k=2)
    assert hits and hits[0].source == "farm-entities.ts"


def test_configured_multiword_aliases_are_matched_as_phrases():
    docs = [
        KnowledgeDocument("cactus.ts", "Cactus", "Cactus size chain harvest and cactus sorting.", "source-code"),
        KnowledgeDocument("runtime.ts", "Runtime", "Python worker execution.", "source-code"),
    ]
    hits = KeywordKnowledgeBase(docs).search("xương rồng", top_k=1)
    assert hits and hits[0].source == "cactus.ts"


def test_water_growth_query_finds_wiki_reference():
    docs = [
        KnowledgeDocument("backend/knowledge-base/wiki/plants-and-growth.md", "Watering",
                          "Water level changes plant growth speed from 1x to 5x. Watering makes plants grow faster.", "wiki-reference"),
        KnowledgeDocument("apps/web/src/game-core/farm/farm-state.ts", "Farm state",
                          "Water is applied to the farm and growth is updated every tick.", "source-code"),
    ]
    hits = KeywordKnowledgeBase(docs).search("Tưới nước làm cây lớn nhanh hơn bao nhiêu lần?", top_k=5)
    assert any(hit.source.endswith("plants-and-growth.md") for hit in hits)


def test_water_return_range_query_handles_vietnamese_stopwords():
    docs = [
        KnowledgeDocument("api-definitions.ts", "get_water return value range",
                          "get_water returns a value in the range from 0 to 1.", "source-code"),
        KnowledgeDocument("farm-state.ts", "Farm water", "Water is applied to the farm.", "source-code"),
    ]
    hits = KeywordKnowledgeBase(docs).search("get_water trả về giá trị trong khoảng nào?", top_k=2)
    assert hits and hits[0].source == "api-definitions.ts"


def test_quantitative_multiplier_query_prefers_numeric_wiki_evidence():
    docs = [
        KnowledgeDocument("farm-state.ts", "Water growth", "Watering makes plants grow faster; growth updates each tick.", "source-code"),
        KnowledgeDocument("plants-and-growth.md", "Watering", "Watering makes plants grow faster. Growth speed scales from 1x to 5x.", "wiki-reference"),
    ]
    hits = KeywordKnowledgeBase(docs).search("Tưới nước làm cây lớn nhanh hơn bao nhiêu lần?", top_k=2)
    assert hits and hits[0].source == "plants-and-growth.md"


def test_current_implementation_source_wins_for_entity_behavior():
    docs = [
        KnowledgeDocument("farm-entities.ts", "Pumpkin behavior", "Pumpkins may die at maturity and merge into giant pumpkins.", "source-code"),
        KnowledgeDocument("plants-and-growth.md", "Pumpkins", "Pumpkins can die when reaching maturity and adjacent ripe pumpkins form a giant pumpkin.", "wiki-reference"),
    ]
    hits = KeywordKnowledgeBase(docs).search("Bí ngô chín có thể chết và tạo giant pumpkin không?", top_k=2)
    assert hits and hits[0].source == "farm-entities.ts"


def test_python_import_query_prefers_policy_over_runtime():
    docs = [
        KnowledgeDocument("apps/web/src/game-core/progression/research-tree.ts", "Import policy",
                          "Verdant disables Python module imports. Import is not available; use the Game API.", "feature-policy"),
        KnowledgeDocument("apps/web/src/game-core/runtime/python-bootstrap.ts", "Python runtime",
                          "Initialize the Python interpreter with Pyodide and execute user code.", "source-code"),
    ]
    hits = KeywordKnowledgeBase(docs).search("Verdant có cho import module Python không?", top_k=2)
    assert hits and hits[0].source.endswith("research-tree.ts")


def test_unknown_teleport_query_does_not_match_generic_drone_document():
    docs = [
        KnowledgeDocument("apps/web/src/game-core/drone/drone-manager.ts", "Drone manager",
                          "Manage drone lifecycle, status, tasks and movement; move drones between farm cells.", "source-code"),
        KnowledgeDocument("apps/web/src/game-core/farm/farm-state.ts", "Farm state",
                          "Update plants and farm state.", "source-code"),
    ]
    assert KeywordKnowledgeBase(docs).search(
        "Làm sao dùng dragon teleport để dịch chuyển drone?", top_k=5
    ) == []


def test_duplicate_chunks_and_repeated_sources_do_not_fill_top_k():
    docs = [
        KnowledgeDocument("farm-state.ts", "Cactus state", "Cactus harvest chain and size sorting.", "source-code"),
        KnowledgeDocument("farm-state.ts", "Duplicate", "Cactus harvest chain and size sorting.", "source-code"),
        KnowledgeDocument("farm-state.ts", "Cactus growth", "Cactus size and cactus harvest behavior.", "source-code"),
        KnowledgeDocument("farm-entities.ts", "Cactus definitions", "Cactus sizes range from 0 to 9 and can be harvested in order.", "source-code"),
    ]
    hits = KeywordKnowledgeBase(docs, max_per_source=1).search("Cactus size and harvest rules", top_k=5)
    assert len([hit for hit in hits if hit.source == "farm-state.ts"]) <= 1
    assert any(hit.source == "farm-entities.ts" for hit in hits)


def test_config_can_be_changed_without_editing_retrieval_code():
    docs = [KnowledgeDocument("custom.md", "Irrigation", "Irrigation improves plant growth.", "wiki")]
    config = {
        "retrieval": {"min_score": 0, "min_query_coverage": 0.5, "max_per_source": 2},
        "aliases": {"phun sương": ["irrigation"]},
        "stopwords": ["co", "khong"],
    }
    hits = KeywordKnowledgeBase(docs, config=config).search("phun sương", top_k=1)
    assert hits and hits[0].source == "custom.md"


def test_minimum_relevance_score_is_configurable():
    docs = [KnowledgeDocument("cactus.ts", "Cactus", "Cactus sizes range from 0 to 9.", "source-code")]
    assert KeywordKnowledgeBase(docs, min_score=100).search("cactus") == []


def test_exact_single_concept_lookup_is_supported():
    docs = [KnowledgeDocument("cactus.ts", "Cactus", "Cactus sizes range from 0 to 9.", "source-code")]
    assert KeywordKnowledgeBase(docs).search("cactus")


def test_empty_query_returns_no_hits():
    kb = KeywordKnowledgeBase([KnowledgeDocument("a.md", "A", "some text", "wiki")])
    assert kb.search("   ") == []


def test_context_builder_returns_sources_and_explicit_no_result_message():
    kb = KeywordKnowledgeBase([KnowledgeDocument("a.md", "A", "reference body", "wiki")])
    context, hits = kb.build_context("reference")
    assert hits and "Source: a.md" in context
    empty_context, empty_hits = kb.build_context("dragon teleport")
    assert empty_hits == [] and "Do not invent" in empty_context
