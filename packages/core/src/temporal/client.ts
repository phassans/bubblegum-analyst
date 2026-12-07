import { Client, Connection } from "@temporalio/client";
import { env } from "../config";

/** Workflow type names shared by the client (web) and the worker. */
export const WORKFLOWS = {
  scheduledRun: "scheduledRunWorkflow",
  goal: "goalWorkflow",
  patrolTick: "patrolTickWorkflow",
  patrolOnNewData: "patrolOnNewDataWorkflow",
} as const;

const globalForTemporal = globalThis as unknown as { __temporal?: Promise<Client> };

/** One gRPC connection per process; Temporal Cloud when an API key is set, local dev server otherwise. */
export function temporalClient(): Promise<Client> {
  globalForTemporal.__temporal ??= (async () => {
    const { TEMPORAL_ADDRESS, TEMPORAL_NAMESPACE, TEMPORAL_API_KEY } = env();
    const connection = await Connection.connect({
      address: TEMPORAL_ADDRESS,
      ...(TEMPORAL_API_KEY ? { tls: true, apiKey: TEMPORAL_API_KEY } : {}),
    });
    return new Client({ connection, namespace: TEMPORAL_NAMESPACE });
  })();
  return globalForTemporal.__temporal;
}
