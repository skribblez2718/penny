"""Exercise real catalog validators, exact expansion and generated documentation offline."""

from pathlib import Path

import pytest

from checks import check_capability_registry as registry
from checks import check_tool_profiles as profiles
from generate_agent_roster import TARGETS, render

ROOT = Path(__file__).resolve().parents[4]
EMMA = ROOT / ".pi/agents/emma.md"


def emma_fixture(tmp_path: Path, **replacements: str) -> Path:
    text = EMMA.read_text(encoding="utf-8")
    fields = registry.parse_frontmatter(EMMA)
    for key, value in replacements.items():
        old = f"{key}: {fields[key]}\n"
        assert text.count(old) == 1
        text = text.replace(old, f"{key}: {value}\n")
    path = tmp_path / "emma.md"
    path.write_text(text, encoding="utf-8")
    return path


def expanded_tools(profile_names: list[str]) -> list[str]:
    return [tool for name in profile_names for tool in profiles.PROFILES[name]]


def test_emma_is_admitted_by_production_validators() -> None:
    fields = registry.parse_frontmatter(EMMA)
    catalog = registry.load_registry()
    assert fields["name"] == "emma"
    assert fields["capability"] == "experiment"
    assert fields["authority"] == "write"
    assert fields["side_effects"] == "external"
    assert registry.check_fields("emma", fields) == []
    assert registry.check_description("emma", fields) == ([], [])
    assert (
        registry.check_neighbors(
            "emma", fields, {agent["capability"] for agent in catalog.values()}
        )
        == []
    )
    assert profiles.check_agent(EMMA) == []
    declared = profiles.split_list(fields["tool_profiles"])
    assert declared == ["filesystem.write", "shell.unbounded", "browser.evaluate", "artifact"]
    tools = profiles.split_list(fields["tools"])
    assert tools == expanded_tools(declared)
    assert len(tools) == len(set(tools))
    assert "browser_evaluate" in tools
    assert "artifact_read" in tools
    assert "browser_run_code_unsafe" not in tools


@pytest.mark.parametrize("effects", ["none", "artifacts", "external"])
def test_consequence_classes_are_accepted(tmp_path: Path, effects: str) -> None:
    fixture = emma_fixture(tmp_path, side_effects=effects)
    assert registry.check_fields("emma", registry.parse_frontmatter(fixture)) == []


def test_unknown_consequence_class_is_refused(tmp_path: Path) -> None:
    fixture = emma_fixture(tmp_path, side_effects="unrestricted")
    errors = registry.check_fields("emma", registry.parse_frontmatter(fixture))
    assert len(errors) == 1
    assert "`side_effects`" in errors[0]
    assert "allowed:" in errors[0]


def test_browser_ladder_splits_page_evaluation_without_expanding_execute() -> None:
    assert [name for name, _ in profiles.LADDERS["browser"]] == [
        "browser.observe",
        "browser.reveal",
        "browser.interact",
        "browser.evaluate",
        "browser.execute",
    ]
    assert profiles.check_ladder_integrity() == []
    assert profiles.build_profiles() == profiles.PROFILES
    assert len(profiles.PROFILES["browser.observe"]) == 26
    assert len(profiles.PROFILES["browser.reveal"]) == 30
    assert len(profiles.PROFILES["browser.interact"]) == 47
    assert profiles.PROFILES["browser.evaluate"] == profiles.PROFILES["browser.interact"] + [
        "browser_evaluate"
    ]
    # Characterize the former execute total and order independently of the new rung.
    assert profiles.PROFILES["browser.execute"] == profiles.PROFILES["browser.interact"] + [
        "browser_evaluate",
        "browser_run_code_unsafe",
        "browser_start_tracing",
        "browser_stop_tracing",
    ]
    assert len(profiles.PROFILES["browser.execute"]) == 51


@pytest.mark.parametrize("authority", ["read", "inspect"])
@pytest.mark.parametrize("rung", ["browser.interact", "browser.evaluate", "browser.execute"])
def test_non_modifying_authorities_cannot_gain_elevated_browser_tools(
    tmp_path: Path, authority: str, rung: str
) -> None:
    names = ["filesystem.observe", rung, "artifact"]
    fixture = emma_fixture(
        tmp_path,
        authority=authority,
        tool_profiles=", ".join(names),
        tools=", ".join(expanded_tools(names)),
    )
    errors = profiles.check_agent(fixture)
    assert any(f"'{rung}' above the 'browser.reveal' ceiling" in error for error in errors)
    assert not any("omits" in error or "no declared profile" in error for error in errors)


def test_write_authority_does_not_waive_unsafe_node_refusal(tmp_path: Path) -> None:
    names = ["filesystem.write", "shell.unbounded", "browser.execute", "artifact"]
    fixture = emma_fixture(
        tmp_path, tool_profiles=", ".join(names), tools=", ".join(expanded_tools(names))
    )
    assert profiles.check_agent(fixture) == [
        "emma: holds forbidden tool 'browser_run_code_unsafe' (no agent may hold it)"
    ]


@pytest.mark.parametrize("defect", ["missing", "extra"])
def test_tool_profile_mismatch_is_refused(tmp_path: Path, defect: str) -> None:
    tools = profiles.split_list(registry.parse_frontmatter(EMMA)["tools"])
    if defect == "missing":
        tools.remove("browser_evaluate")
        expected = "profile grants 'browser_evaluate' but `tools:` omits it"
    else:
        tools.append("word_generate")
        expected = "holds 'word_generate' but no declared profile grants it"
    fixture = emma_fixture(tmp_path, tools=", ".join(tools))
    assert profiles.check_agent(fixture) == [f"emma: {expected}"]


def test_unknown_profile_is_refused(tmp_path: Path) -> None:
    fixture = emma_fixture(tmp_path, tool_profiles="browser.unknown, artifact")
    errors = profiles.check_agent(fixture)
    assert len(errors) == 1
    assert "unknown tool profile(s)" in errors[0]


def test_existing_catalog_entries_still_conform_without_elevated_browser_grants() -> None:
    existing = [path for path in sorted(EMMA.parent.glob("*.md")) if path != EMMA]
    assert existing
    for path in existing:
        assert profiles.check_agent(path) == []
        fields = registry.parse_frontmatter(path)
        assert "browser.evaluate" not in profiles.split_list(fields["tool_profiles"])
        assert "browser.execute" not in profiles.split_list(fields["tool_profiles"])


def test_generated_roster_regions_are_current_and_include_emma() -> None:
    catalog = registry.load_registry()
    without_emma = {name: fields for name, fields in catalog.items() if name != "emma"}
    for target in TARGETS:
        text = target.read_text(encoding="utf-8")
        assert render(text, catalog) == text, str(target.relative_to(ROOT))
        # A plausible omission must be visible even if all tables remain well-formed.
        assert render(text, without_emma) != text, str(target.relative_to(ROOT))
