#!/usr/bin/env python3
"""
generate_agent_roster.py — Emit roster tables into marked doc regions from the registry.

Hand-maintained roster tables drift. The repository already proved this: a
four-agent enumeration survived in the prompt-layer docs long after the roster
reached eight. Every roster table therefore lives inside a marked region and is
regenerated from `.pi/agents/*.md` frontmatter, which is the single source of truth.

Marked regions look like:

    <!-- BEGIN GENERATED: roster -->
    ...generated content...
    <!-- END GENERATED -->

The generated `roster` uses only name and description.

The generator is idempotent: running it twice produces byte-identical files.

Usage:
    python scripts/system/generate_agent_roster.py            # write
    python scripts/system/generate_agent_roster.py --check    # CI: fail if stale
"""

import argparse
import re
import sys
from pathlib import Path

AgentRecord = dict[str, str]
Registry = dict[str, AgentRecord]

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(PROJECT_ROOT / "scripts" / "system" / "checks"))

from check_capability_registry import load_registry  # noqa: E402

# Docs that carry generated roster regions.
TARGETS = [
    PROJECT_ROOT / "docs" / "agents" / "agents" / "capability-registry.md",
    PROJECT_ROOT / "docs" / "humans" / "agents" / "capability-registry.md",
    PROJECT_ROOT / "docs" / "humans" / "agents" / "overview.md",
    PROJECT_ROOT / "README.md",
]


def block_roster(registry: Registry) -> str:
    lines = ["| Agent | When to use |", "| --- | --- |"]
    for name, fields in sorted(registry.items()):
        description = fields["description"].replace("|", r"\|")
        lines.append(f"| `{name}` | {description} |")
    return "\n".join(lines)


def _normalize(text: str) -> str:
    """Content identity, ignoring whitespace.

    Prettier realigns Markdown table pipes after this generator writes them. If
    staleness were judged byte-exactly, the two tools would rewrite each other
    forever. The generator owns a region's *content*; the formatter owns its
    whitespace. Comparing normalized text keeps each authoritative over exactly
    the thing it should be.
    """

    def canon(line: str) -> str:
        line = " ".join(line.split())
        if not line.startswith("|"):
            return line
        # Table row: strip cell padding, and collapse separator runs so the
        # generator's `|---|` equals the formatter's `| ------------ |`.
        cells = [cell.strip() for cell in line.split("|")]
        cells = [re.sub(r"^:?-{2,}:?$", "-", cell) for cell in cells]
        return "|".join(cells)

    return "\n".join(canon(line) for line in text.strip().splitlines() if line.strip())


def render(text: str, registry: Registry) -> str:
    def replace(match: re.Match[str]) -> str:
        body = block_roster(registry)
        if _normalize(match[1]) == _normalize(body):
            # Content is current; preserve the formatter's whitespace verbatim.
            return match.group(0)
        return f"<!-- BEGIN GENERATED: roster -->\n\n{body}\n\n<!-- END GENERATED -->"

    return re.sub(
        r"<!-- BEGIN GENERATED: roster -->(.*?)<!-- END GENERATED -->",
        replace,
        text,
        flags=re.S,
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="fail if any target is stale")
    args = parser.parse_args()

    registry = load_registry()
    stale: list[Path] = []
    written: list[Path] = []

    for target in TARGETS:
        if not target.exists():
            print(f"  skip (absent): {target.relative_to(PROJECT_ROOT)}")
            continue
        current = target.read_text(encoding="utf-8")
        updated = render(current, registry)
        if current == updated:
            continue
        if args.check:
            stale.append(target)
        else:
            target.write_text(updated, encoding="utf-8")
            written.append(target)

    if args.check:
        if stale:
            print(f"FAIL: {len(stale)} generated region(s) are stale:")
            for path in stale:
                print(f"  - {path.relative_to(PROJECT_ROOT)}")
            print("\nRun: python scripts/system/generate_agent_roster.py")
            return 1
        print("PASS: all generated roster regions are current")
        return 0

    for path in written:
        print(f"  updated: {path.relative_to(PROJECT_ROOT)}")
    print(f"PASS: generated roster regions ({len(written)} file(s) changed)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
