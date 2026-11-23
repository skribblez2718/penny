#!/usr/bin/env python3
"""Check the runtime fields and routing descriptions in the project agent catalog."""

import argparse
import json
import re
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[3]
AGENTS_DIR = PROJECT_ROOT / ".pi" / "agents"
DESCRIPTION_HARD_LIMIT = 1024
DESCRIPTION_PREFERRED_LIMIT = 500
POSITIVE_TRIGGER = re.compile(r"\buse\s+(?:when|for|to|if|on)\b", re.IGNORECASE)
ANTI_CASE = re.compile(r"\b(?:do not use|don't use|do not apply|avoid using)\b", re.IGNORECASE)
REQUIRED = {"name", "description", "tools"}
OPTIONAL = {"model", "provider", "thinking"}
THINKING_LEVELS = {"off", "minimal", "low", "medium", "high", "xhigh"}


def parse_frontmatter(path: Path) -> dict[str, str]:
    """Read the catalog's supported single-line field format without discarding duplicates."""
    match = re.match(r"^---\n(.*?)\n---(?:\n|$)", path.read_text(encoding="utf-8"), re.S)
    if not match:
        raise ValueError(f"{path.stem}: missing frontmatter")
    fields: dict[str, str] = {}
    for line in match[1].splitlines():
        entry = re.fullmatch(r"([a-z_]+):[ \t]*(.*)", line)
        if entry is None:
            raise ValueError(f"{path.stem}: use one field per frontmatter line")
        key, value = entry.groups()
        if key in fields:
            raise ValueError(f"{path.stem}: duplicate frontmatter key `{key}`")
        fields[key] = value.strip()
    return fields


def load_registry() -> dict[str, dict[str, str]]:
    return {path.stem: parse_frontmatter(path) for path in sorted(AGENTS_DIR.glob("*.md"))}


def check_fields(agent: str, fm: dict[str, str]) -> list[str]:
    errors = [f"{agent}: missing or empty `{key}`" for key in sorted(REQUIRED) if not fm.get(key)]
    errors.extend(
        f"{agent}: unsupported frontmatter key `{key}`"
        for key in sorted(fm.keys() - REQUIRED - OPTIONAL)
    )
    errors.extend(f"{agent}: empty `{key}`" for key in sorted(OPTIONAL & fm.keys()) if not fm[key])
    if fm.get("name") != agent or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", agent):
        errors.append(f"{agent}: `name` must be lowercase and match the filename")
    if "thinking" in fm and fm["thinking"] not in THINKING_LEVELS:
        errors.append(f"{agent}: invalid `thinking` level")
    return errors


def check_description(agent: str, fm: dict[str, str]) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []
    description = fm.get("description", "")
    length = len(description)
    if not POSITIVE_TRIGGER.search(description):
        errors.append(
            f"{agent}: description needs a positive routing clause such as 'Use when/for/to …'"
        )
    if not ANTI_CASE.search(description):
        errors.append(f"{agent}: description needs an anti-case clause such as 'Do not use …'")
    if length > DESCRIPTION_HARD_LIMIT:
        errors.append(
            f"{agent}: description is {length} chars, above the hard limit of {DESCRIPTION_HARD_LIMIT}"
        )
    elif length > DESCRIPTION_PREFERRED_LIMIT:
        warnings.append(
            f"{agent}: description is {length} chars, above the preferred target of {DESCRIPTION_PREFERRED_LIMIT}"
        )
    return errors, warnings


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--json", action="store_true", help="emit the catalog as JSON")
    args = parser.parse_args()
    try:
        registry = load_registry()
    except ValueError as exc:
        print(f"FAIL: {exc}")
        return 1
    if not registry:
        print("FAIL: no agent definitions found")
        return 1
    errors: list[str] = []
    warnings: list[str] = []
    for agent, fields in registry.items():
        errors.extend(check_fields(agent, fields))
        description_errors, description_warnings = check_description(agent, fields)
        errors.extend(description_errors)
        warnings.extend(description_warnings)
    if errors:
        print("\n".join(["FAIL: agent catalog", *errors]))
        return 1
    if args.json:
        print(json.dumps(registry, indent=2))
    else:
        for warning in warnings:
            print(f"  warn: {warning}")
        print(f"PASS: agent catalog ({len(registry)} definitions)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
