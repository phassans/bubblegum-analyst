import { NativeConnection, Worker } from "@temporalio/worker";
import { env } from "@bubblegum/core/config";
import { autoPatrol } from "@bubblegum/core/goals";
import * as activities from "./activities";

/** Long-running process (a Vercel Daemon in production, a terminal locally) that executes schedules. */
async function main() {
  const { TEMPORAL_ADDRESS, TEMPORAL_NAMESPACE, TEMPORAL_API_KEY, TEMPORAL_TASK_QUEUE } = env();
  const connection = await NativeConnection.connect({
    address: TEMPORAL_ADDRESS,
    ...(TEMPORAL_API_KEY ? { tls: true, apiKey: TEMPORAL_API_KEY } : {}),
  });

  const worker = await Worker.create({
    connection,
    namespace: TEMPORAL_NAMESPACE,
    taskQueue: TEMPORAL_TASK_QUEUE,
    workflowsPath: new URL("./workflows.ts", import.meta.url).pathname,
    activities,
  });

  // Daily patrol: a Temporal Schedule, created or brought in line with config on every start.
  await autoPatrol.ensureDailySchedule().catch((error) => console.error("Could not set up the daily patrol schedule", error));

  console.log(`Worker listening on task queue "${TEMPORAL_TASK_QUEUE}" at ${TEMPORAL_ADDRESS}`);
  // run() resolves once a shutdown signal (SIGTERM on a Vercel Daemon rollout) has drained in-flight work.
  await worker.run();
  console.log("Worker stopped cleanly");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
