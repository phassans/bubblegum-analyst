/**
 * End-to-end smoke test without the model: query the catalog, prove the SQL sandbox
 * holds, and send a one-off scheduled message through Temporal to the web inbox.
 * Run: pnpm --filter @bubblegum/core smoke   (needs Postgres, Temporal and the worker running)
 */
import { catalog } from "../src/catalog";
import { listInbox, webInbox } from "../src/delivery";
import { createScheduleService } from "../src/schedules";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const vacancy = await catalog.withDatabase((db) =>
    db.query(`
      SELECT property, as_of,
             round(100.0 * count(*) FILTER (WHERE status = 'vacant' AND NOT is_pre_leased) / count(*), 2) AS vacancy_pct
      FROM rent_roll GROUP BY ALL ORDER BY property, as_of`),
  );
  console.table(vacancy.rows);

  for (const sql of [
    "COPY rent_roll TO '/tmp/leak.csv'",
    "SELECT * FROM read_csv('/etc/hosts')",
    "SELECT 1; DROP TABLE rent_roll",
    "SET enable_external_access = true",
  ]) {
    const error = await catalog.withDatabase((db) => db.query(sql)).then(
      () => undefined,
      (e: Error) => e.message,
    );
    console.log(error ? `blocked: ${sql}\n   -> ${error.slice(0, 90)}` : `NOT BLOCKED: ${sql}`);
  }

  const inbox = await webInbox();
  const schedule = await createScheduleService().create({
    destinationId: inbox.id,
    title: "Smoke test",
    cadence: { type: "once", at: new Date(Date.now() + 3_000).toISOString() },
    action: { type: "message", text: `Hello from Temporal at ${new Date().toISOString()}` },
  });
  for (let i = 0; i < 20; i++) {
    await sleep(1_000);
    const hit = (await listInbox()).find((n) => n.scheduleId === schedule.id && n.delivery.status === "delivered");
    if (hit) return console.log(`delivered after ${i + 1}s: ${hit.body}`);
  }
  throw new Error("Scheduled message was not delivered");
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
