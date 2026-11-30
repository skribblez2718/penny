from __future__ import annotations

from pathlib import Path

import pytest

from checks import check_orchestration_guards as guard


@pytest.fixture
def runtime_source(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    app = tmp_path / "apps" / "orchestration"
    runtime = app / "src"
    runtime.mkdir(parents=True)
    (tmp_path / "pyproject.toml").touch()
    monkeypatch.setattr(guard, "ROOT", tmp_path)
    monkeypatch.setattr(guard, "APP", app)
    monkeypatch.setattr(guard, "RUNTIME", runtime)
    monkeypatch.setattr(guard, "SKILL", tmp_path / ".pi" / "extensions" / "skill")
    monkeypatch.setattr(guard, "OBSERVABILITY_APP", tmp_path / "apps" / "observability")
    monkeypatch.setattr(
        guard, "OBSERVABILITY_EXTENSION", tmp_path / ".pi" / "extensions" / "observability"
    )
    return runtime / "state.ts"


def test_allows_distinct_staging_name_and_root_property(runtime_source: Path) -> None:
    runtime_source.write_text(
        'const staging = ".penny-locked-writes-v1";\nconst root = this.pennyRoot;\n',
        encoding="utf-8",
    )
    assert guard.source_violations() == []


@pytest.mark.parametrize(
    "expression",
    ('join(project, ".penny", "state.db")', '".penny/state.db"', "`${project}/.penny/state.db`"),
)
def test_refuses_legacy_penny_directory(runtime_source: Path, expression: str) -> None:
    runtime_source.write_text(f"const state = {expression};\n", encoding="utf-8")
    assert guard.source_violations() == [
        "apps/orchestration/src/state.ts:1: project-local .penny runtime path remains"
    ]
