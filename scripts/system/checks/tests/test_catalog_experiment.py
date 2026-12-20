"""Check catalog runtime fields and explicit tool ceilings."""

from pathlib import Path

import pytest

from checks import check_capability_registry as registry
from checks import check_tool_profiles as profiles
from generate_agent_roster import TARGETS, render


def fixture(tmp_path: Path, name: str, tools: str, extra: str = "") -> Path:
    path = tmp_path / f"{name}.md"
    path.write_text(f"---\nname: {name}\ntools: {tools}\n{extra}---\n", encoding="utf-8")
    return path


def test_live_catalog_uses_only_runtime_fields() -> None:
    catalog = registry.load_registry()
    assert catalog
    for name, fields in catalog.items():
        assert registry.check_fields(name, fields) == []
        assert "thinking" not in fields, f"{name}: shipped agents inherit Pi's thinking default"
        assert profiles.check_agent(registry.AGENTS_DIR / f"{name}.md") == []
    assert "browser_evaluate" in catalog["emma"]["tools"].split(", ")


def test_obsolete_metadata_and_duplicate_keys_fail(tmp_path: Path) -> None:
    path = fixture(tmp_path, "emma", "read", "authority: write\n")
    assert any(
        "unsupported frontmatter key `authority`" in error
        for error in registry.check_fields("emma", registry.parse_frontmatter(path))
    )
    path = fixture(tmp_path, "emma", "read", "tools: write\n")
    with pytest.raises(ValueError, match="duplicate frontmatter key `tools`"):
        registry.parse_frontmatter(path)


@pytest.mark.parametrize(
    ("agent", "extra", "expected"),
    [
        ("emma", "browser_evaluate", ""),
        ("echo", "browser_click", ""),
        ("echo", "browser_evaluate", "browser ceiling"),
        ("emma", "browser_run_code_unsafe", "browser ceiling"),
        ("emma", "browser_start_tracing", "browser ceiling"),
        ("echo", "unregistered_example_tool", "not admitted"),
        ("echo", "knowledge_base_read", "not admitted"),
        ("echo", "knowledge_base_maintain", "not admitted"),
        ("echo", "memory_add_drawer", "not admitted"),
        ("echo", "artifact_read", "duplicate tool"),
        ("echo", "", "no empty entries"),
    ],
)
def test_catalog_tool_ceiling(tmp_path: Path, agent: str, extra: str, expected: str) -> None:
    path = fixture(tmp_path, agent, f"artifact_read, {extra}")
    errors = profiles.check_agent(path)
    if expected:
        assert len(errors) == 1 and expected in errors[0]
    else:
        assert errors == []


def test_catalog_requires_exact_artifact_reader(tmp_path: Path) -> None:
    errors = profiles.check_agent(fixture(tmp_path, "emma", "read"))
    assert errors == [
        "emma: required tool 'artifact_read' is missing",
    ]


def test_generated_rosters_are_current_and_idempotent() -> None:
    catalog = registry.load_registry()
    for path in TARGETS:
        text = path.read_text(encoding="utf-8")
        assert "<!-- BEGIN GENERATED: roster -->" in text
        assert render(text, catalog) == text
