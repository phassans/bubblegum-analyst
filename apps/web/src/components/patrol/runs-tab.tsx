"use client";

import { EmptyHint } from "@/components/activity/schedule-list";
import type { GoalJson } from "@/lib/types";
import { RunCard } from "./run-card";
import { RunDetail } from "./run-detail";

/** Every patrol cycle and long task: list on the left, the selected run role by role on the right. */
export function RunsTab({
  goals,
  selectedId,
  onSelect,
  onChange,
}: {
  goals: GoalJson[] | undefined;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onChange: () => void;
}) {
  if (!goals) return null;
  if (goals.length === 0) {
    return <EmptyHint>No runs yet. Run patrol, or ask in chat for a long report such as “prepare a health report on Maple Court”.</EmptyHint>;
  }
  const selected = goals.find((g) => g.id === selectedId) ?? goals[0]!;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[20rem_1fr]">
      <ul className="divide-y overflow-hidden rounded-xl border bg-card lg:sticky lg:top-0">
        {goals.map((g) => (
          <RunCard key={g.id} goal={g} selected={g.id === selected.id} onOpen={() => onSelect(g.id)} />
        ))}
      </ul>
      <div className="overflow-hidden rounded-xl border bg-card">
        <RunDetail goal={selected} onChange={onChange} />
      </div>
    </div>
  );
}
