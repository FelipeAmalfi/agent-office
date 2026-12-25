import pytest

from app.config import Settings


def test_configuration_is_secure_by_default() -> None:
    assert Settings.from_environment({}) == Settings()


def test_origins_and_docs_can_be_explicitly_enabled() -> None:
    settings = Settings.from_environment(
        {
            "AGENT_OFFICE_ALLOWED_ORIGINS": "http://localhost:5173, https://example.test",
            "AGENT_OFFICE_EXPOSE_DOCS": "true",
        }
    )
    assert settings.allowed_origins == ("http://localhost:5173", "https://example.test")
    assert settings.expose_docs


@pytest.mark.parametrize(
    "origin",
    [
        "*",
        "https://*.example.test",
        "ftp://example.test",
        "https://",
        "https://user:pass@example.test",
        "https://example.test/path",
        "https://example.test?q=1",
        "https://example.test#fragment",
        "https://example.test?",
        "https://example.test#",
        "https://example.test:99999",
        "https://example.test:",
        "https://bad host",
        "https://example.test\\bad",
    ],
)
def test_rejects_non_explicit_origins(origin: str) -> None:
    with pytest.raises(ValueError, match="Invalid CORS origin"):
        Settings(allowed_origins=(origin,))


def test_rejects_invalid_docs_flag() -> None:
    with pytest.raises(ValueError, match="must be true or false"):
        Settings.from_environment({"AGENT_OFFICE_EXPOSE_DOCS": "yes"})
