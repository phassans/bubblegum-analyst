"use client";

import { useRef } from "react";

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
  // Below lg the details sit under the whole list: bring them into view when a run is tapped.
  const detail = useRef<HTMLDivElement>(null);
  function open(id: string) {
    onSelect(id);
    if (window.matchMedia("(max-width: 1023px)").matches) {
      requestAnimationFrame(() => detail.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
  }

  if (!goals) return null;
  if (goals.length === 0) {
    return <EmptyHint>No runs yet. Run patrol, or ask in chat for a long report such as “prepare a health report on Maple Court”.</EmptyHint>;
  }
  const selected = goals.find((g) => g.id === selectedId) ?? goals[0]!;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[20rem_1fr]">
      <ul className="divide-y overflow-hidden rounded-xl border bg-card lg:sticky lg:top-0">
        {goals.map((g) => (
          <RunCard key={g.id} goal={g} selected={g.id === selected.id} onOpen={() => open(g.id)} />
        ))}
      </ul>
      <div ref={detail} className="scroll-mt-4 overflow-hidden rounded-xl border bg-card">
        <RunDetail goal={selected} onChange={onChange} />
      </div>
    </div>
  );
}
