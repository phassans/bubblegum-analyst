/**
 * Ask the agent every question in the sample-data answer key and print its answer
 * next to the expected one. A cheap regression check for prompts and tools.
 * Run: pnpm --filter @bubblegum/core eval   (needs the sample data uploaded)
 */
import { readFile } from "node:fs/promises";
import { createAnalystAgent } from "../src/agent";
import { webInbox } from "../src/delivery";

interface EvalQuestion {
  q: string;
  a: unknown;
}

async function main() {
  const key = JSON.parse(await readFile(new URL("../../../sample-data/out/answer_key.json", import.meta.url), "utf8"));
  const questions: EvalQuestion[] = key.eval_questions;
  const destination = await webInbox();

  const results = await Promise.all(
    questions.map(async ({ q, a }) => {
      const agent = createAnalystAgent({ destination, channel: "web", timezone: "America/Los_Angeles", now: new Date() });
      const started = Date.now();
      const result = await agent.generate({ prompt: q });
      return { q, expected: a, answer: result.text, steps: result.steps.length, seconds: (Date.now() - started) / 1000 };
    }),
  );

  for (const r of results) {
    console.log(`\n## ${r.q}\nexpected: ${JSON.stringify(r.expected)}\n(${r.steps} steps, ${r.seconds.toFixed(1)}s)\n${r.answer}`);
  }
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
