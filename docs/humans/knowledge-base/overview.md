# Documentation graph

Penny uses AGENTS.md and the current Markdown files to find project guidance.
Editing those files requires no graph refresh. The optional graph application
stores a derived index for operator use and separate research. It is independent
of durable memory and workflow artifacts.

Pi offers no documentation graph tools to the primary model or catalog agents.
Use the [operator CLI](../../../apps/knowledge-base/README.md#operator-cli) only
for separately authorized maintenance. Existing data stays in place.

**Enriching the graph.** An operator with verified current section IDs can
request a bounded enrichment batch from the trusted primary terminal.

Pi normally asks before sending the exact excerpts. If the operator has set `PENNY_KB_OPENAI_TERRA_PUBLIC_DOCS=1` in the protected `.env` and restarted Pi, running `/kb-enrich` on those IDs authorizes sending them to exact `openai/gpt-6.1-terra` without a disclosure prompt. Verify the material is public before invoking the command. This does not change conversation or SDK permissions; catalog agents cannot maintain or enrich the graph.

Before approving publication, review what's added, what stays and what would be removed, including why. A later batch does not delete earlier findings just by omitting them. Refresh and rebuild recheck existing findings against their exact source and context without calling a model; if the edit invalidates evidence, removal needs explicit review before publication. These actions don't edit Markdown or give the findings authority over the originals.

For commands, configuration, and a synthetic live trial, see the [Pi extension runbook](../../../.pi/extensions/knowledge-base/README.md). For the local Neo4j service, including its Community credential boundary, see [local graph operations](../../../apps/knowledge-base/OPERATIONS.md).
