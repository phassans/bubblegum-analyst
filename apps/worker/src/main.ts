import { NativeConnection, Worker } from "@temporalio/worker";
import { env } from "@bubblegum/core/config";
import * as activities from "./activities";

/** Long-running process (Railway in production, a terminal locally) that executes schedules. */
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

  console.log(`Worker listening on task queue "${TEMPORAL_TASK_QUEUE}" at ${TEMPORAL_ADDRESS}`);
  await worker.run();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
