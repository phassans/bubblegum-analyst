/**
 * One-off: rewrite approved findings written before the brief format into it (a plain headline; What's
 * happening, Why it matters, What to do, Evidence), keeping every number. Writes a JSON backup of the originals to
 * the file given as the first argument before changing anything.
 *   npx tsx --env-file=<env file> scripts/rewrite-finding-briefs.ts <backup.json>
 */
import { existsSync, writeFileSync } from "node:fs";
import { generateText, Output } from "ai";
import { eq } from "drizzle-orm";
import { env } from "../src/config";
import { db, findings } from "../src/db";
import { z } from "zod";
import { composeFindingBody, FindingBriefSchema, parseFindingBody, PLAIN_HEADLINE } from "../src/goals/brief";

const backup = process.argv[2];
if (!backup) throw new Error("Usage: rewrite-finding-briefs.ts <backup.json>");
// Never overwrite an earlier backup: after a partial run it holds the only copy of what was rewritten.
if (existsSync(backup)) throw new Error(`${backup} exists: pass a new path so the earlier backup is kept.`);
const rows = (await db().select().from(findings).where(eq(findings.verdict, "approved"))).filter((f) => !parseFindingBody(f.body));
writeFileSync(
  backup,
  JSON.stringify(
    rows.map((f) => ({ id: f.id, headline: f.headline, body: f.body })),
    null,
    2,
  ),
);
console.log(`${rows.length} finding(s) to rewrite; originals saved.`);
let failed = 0;
for (const f of rows) {
  try {
    const { output } = await generateText({
      model: env().CHAT_MODEL,
      output: Output.object({ schema: z.object({ headline: z.string().describe(PLAIN_HEADLINE), brief: FindingBriefSchema }) }),
      prompt: `Rewrite this property-management finding for a busy asset manager. Keep every number exactly; add no facts.
Property: ${f.property}. Headline: ${f.headline}. Annual impact: about $${Math.round(f.impactUsdPerYear).toLocaleString("en-US")}.

${f.body}`,
    });
    await db()
      .update(findings)
      .set({ headline: output.headline, body: composeFindingBody(output.brief) })
      .where(eq(findings.id, f.id));
    console.log(`rewrote ${f.id.slice(0, 8)}: ${output.headline}`);
  } catch (error) {
    failed++;
    console.error(`skipped ${f.id.slice(0, 8)} (left as it was): ${error instanceof Error ? error.message : String(error)}`);
  }
}
if (failed > 0) console.log(`${failed} finding(s) left unchanged; re-run with a new backup path to retry them.`);
process.exit(0);
