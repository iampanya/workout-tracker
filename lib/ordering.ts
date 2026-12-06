// Ordering rules shared by every ordered child list (session exercises, routine exercises). Pure.

// max(position) + 1, never count(*): removing a middle item leaves a gap, so a count could collide
// with a unique(parent_id, position) constraint. Positions start at 0.
export function nextPosition(maxPosition: number | null): number {
  return maxPosition === null ? 0 : maxPosition + 1;
}
