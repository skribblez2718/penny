// Reviewed entry points for readers who arrive at a substantive original first.
// These anchors identify a selection, not its members or their reading obligations.
// Membership comes from the captured index ancestry; leaf rules still own applicability.
export const topicSelectors = [
  {
    index: "docs/agents/coding/AGENTS.md",
    anchor: "docs/agents/coding/conventions.md#subject-guidance",
    label: "Coding",
  },
  {
    index: "docs/agents/coding/security/AGENTS.md",
    anchor: "docs/agents/coding/security/security-invariants.md#applies-when",
    label: "Security",
  },
  {
    index: "docs/agents/coding/data-systems/AGENTS.md",
    anchor: "docs/agents/coding/refactoring/data-models.md#durable-data-and-external-formats",
    label: "Data Systems",
  },
] as const;

export function selectorsFor(ancestry: readonly { owner: { path: string } }[]) {
  return topicSelectors.filter(({ index }) => ancestry.some(({ owner }) => owner.path === index));
}
