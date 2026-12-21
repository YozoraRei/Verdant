from backend.app.gemini import get_model_chain


def test_fallback_models_are_ordered_and_deduplicated(monkeypatch):
    monkeypatch.setenv("GEMINI_MODEL", "primary")
    monkeypatch.setenv(
        "GEMINI_FALLBACK_MODELS",
        "fallback-a, fallback-b,primary,,fallback-a",
    )
    monkeypatch.delenv("GEMINI_FALLBACK_MODEL", raising=False)

    assert get_model_chain() == [
        "primary",
        "fallback-a",
        "fallback-b",
    ]


def test_legacy_single_fallback_is_supported(monkeypatch):
    monkeypatch.setenv("GEMINI_MODEL", "primary")
    monkeypatch.setenv("GEMINI_FALLBACK_MODELS", "")
    monkeypatch.setenv("GEMINI_FALLBACK_MODEL", "legacy-fallback")

    assert get_model_chain() == ["primary", "legacy-fallback"]


def test_empty_fallback_disables_fallback(monkeypatch):
    monkeypatch.setenv("GEMINI_MODEL", "primary")
    monkeypatch.setenv("GEMINI_FALLBACK_MODELS", "")
    monkeypatch.setenv("GEMINI_FALLBACK_MODEL", "")

    assert get_model_chain() == ["primary"]
