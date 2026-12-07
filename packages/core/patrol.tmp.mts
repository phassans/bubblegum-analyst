import { goalService, PATROL_GOAL } from "./src/goals";
import { webInbox } from "./src/delivery";
const dest = await webInbox();
const goal = await goalService.start({ kind: "patrol", title: "Patrol (test)", goal: PATROL_GOAL, destinationId: dest.id });
console.log("goal", goal.id);
const seen = new Set<string>();
for (let i = 0; i < 90; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  const [view] = (await goalService.list({ limit: 5 })).filter((g) => g.id === goal.id);
  for (const e of view!.events) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    const d = e.detail as any;
    const line = d.role === "scanner" ? `${d.signals.length} signals` : d.role === "planner" ? `${d.summary} | ${d.workItems.map((w: any) => w.id + ": " + w.question).join(" || ")}` : d.role === "investigator" ? `${d.workItemId} ${d.status} ${d.note ?? d.investigation?.outcome ?? ""} ${d.investigation ? "| " + d.investigation.headline + " | $" + Math.round(d.investigation.impactUsdPerYear) : ""}` : d.role === "critic" ? `${d.verdict}: ${d.findingHeadline} — ${d.reason}` : JSON.stringify(d).slice(0, 300);
    console.log(`[${Math.round((e.createdAt.getTime() - goal.createdAt.getTime()) / 1000)}s] ${d.role}: ${line}`);
  }
  if (["completed", "failed", "cancelled"].includes(view!.status)) {
    console.log("STATUS", view!.status, "cost $" + view!.costUsd.toFixed(3), view!.error ?? "");
    break;
  }
}
process.exit(0);
