import "server-only";
import { createAnalystAgent, type AgentContext } from "@bubblegum/core/agent";
import { uploadSpreadsheet } from "@bubblegum/core/catalog";
import { env } from "@bubblegum/core/config";
import { upsertDestination } from "@bubblegum/core/delivery";
import {
  FINDING_ASK_ACTION,
  FINDING_FEEDBACK_ACTION,
  findingBrief,
  findingDetail,
  findingUrl,
  goalService,
  parseFeedbackValue,
  patrolCardForGoal,
} from "@bubblegum/core/goals";
import { formatAttachmentNote } from "@bubblegum/core/catalog/attachment-note";
import { isWatchFinding } from "@bubblegum/core/goals/brief";
import { appendTurn, historyOf, TEAMS_REACTION, tapbackFor, teamsBot, type ConversationState, type TeamsBot } from "@bubblegum/core/teams";
import type { ModelMessage } from "ai";
import type { Message, Thread } from "chat";

const SPREADSHEET = /\.(xlsx|xlsm|xls|ods|csv|tsv)$/i;

/**
 * Teams behaviour: every DM goes to the same analyst agent as the web chat.
 * Each conversation is registered as a destination, so schedules created here
 * deliver back to this chat. Spreadsheets attached in Teams are ingested too.
 */
function registerHandlers(bot: TeamsBot): TeamsBot {
  bot.onDirectMessage(async (thread, message) => {
    // A tapback in the tone of the message (thanks, a yes, an alert to set up, a file): best effort, never blocks the answer.
    const tapback = tapbackFor(message.text ?? "", { hasFile: (message.attachments ?? []).some((a) => a.name && SPREADSHEET.test(a.name) && a.fetchData) });
    if (tapback) void thread.adapter.addReaction(thread.id, message.id, TEAMS_REACTION[tapback]).catch(() => undefined);
    await thread.startTyping();
    const uploadNote = await ingestAttachments(message);
    const text = [message.text, uploadNote].filter(Boolean).join("\n\n");
    if (!text) return;
    await answer(thread, message.author.fullName, text);
  });

  // "Ask" on a patrol card finding: the analyst opens a conversation about it in this chat, with the
  // finding's evidence in context; the user then just keeps typing (the id stays in the history).
  bot.onAction(FINDING_ASK_ACTION, async (event) => {
    // Action events type their thread loosely; it is the same DM thread the card was posted in.
    const thread = event.thread as Thread | null;
    const id = event.value ?? "";
    if (!thread || !/^[0-9a-f-]{36}$/i.test(id)) return;
    try {
      await thread.startTyping();
      const detail = await findingDetail(id);
      if (!detail) {
        await thread.post("I couldn't find that finding any more.");
        return;
      }
      const prompt = `Tell me about the patrol finding "${detail.title}" (finding id ${id}): what is behind it, and what should I do next? Keep it short and offer a few follow-up questions.`;
      await answer(thread, event.user.fullName, prompt, {
        id,
        brief: findingBrief(detail),
        ...(isWatchFinding(detail.finding) ? {} : { property: detail.finding.property }),
      });
    } catch (error) {
      console.error("Patrol card Ask failed", { findingId: id, error });
      await thread.post(`Sorry, I couldn't open that finding. It is on the Patrol page: ${findingUrl(id)}`).catch(() => {});
    }
  });

  // Patrol card buttons: record feedback exactly as the Patrol page does, then re-render the card in place.
  bot.onAction(FINDING_FEEDBACK_ACTION, async (event) => {
    const parsed = parseFeedbackValue(event.value);
    if (!parsed) {
      console.warn("Ignored a patrol card action with an unexpected value", event.value);
      return;
    }
    try {
      const finding = await goalService.feedback(parsed.findingId, parsed.feedback);
      if (!event.messageId) return;
      // Two quick clicks can finish out of order and the later edit can carry older state. After editing,
      // read again and re-edit until the card matches the database, so the last edit is always current.
      let posted = "";
      for (let pass = 0; pass < 3; pass++) {
        const card = await patrolCardForGoal(finding.goalId);
        if (!card || JSON.stringify(card) === posted) break;
        await bot.getAdapter("teams").editMessage(event.threadId, event.messageId, { adaptiveCard: card, fallbackText: "Patrol findings" });
        posted = JSON.stringify(card);
      }
    } catch (error) {
      console.error("Patrol card feedback failed", { findingId: parsed.findingId, error });
      await event.thread?.post(`Sorry, I couldn't record that. You can mark it on its page: ${findingUrl(parsed.findingId)}`).catch(() => {});
    }
  });
  return bot;
}

/** One analyst turn in a Teams chat: the same agent as the web, with this conversation's memory. */
async function answer(thread: Thread, author: string | undefined, text: string, finding?: AgentContext["finding"]) {
  const destination = await upsertDestination("teams", thread.channelId, author || "Teams user");
  const state = (await thread.state) as ConversationState | null;
  const agent = createAnalystAgent({
    destination,
    channel: "teams",
    timezone: env().DEFAULT_TIMEZONE,
    now: new Date(),
    finding,
  });
  const result = await agent.stream({
    messages: [...historyOf(state), { role: "user", content: text }],
    abortSignal: thread.signal,
  });
  await thread.post(result.fullStream);
  await saveTurn(thread, state, text, await result.responseMessages);
  const sources = sourcesLine(await result.steps);
  // Best effort, after the turn is saved: a failed extra post must not lose the conversation.
  if (sources) await thread.post(sources).catch(() => undefined);
}

/** "Answered from …": the tables the answer's queries read, as the web shows under each answer. */
function sourcesLine(steps: { toolResults: { output: unknown }[] }[]): string | undefined {
  const byTable = new Map<string, Set<string>>();
  for (const step of steps) {
    for (const r of step.toolResults) {
      const sources = (r.output as { sources?: { table: string; files: string[] }[] } | undefined)?.sources ?? [];
      for (const s of sources) byTable.set(s.table, new Set([...(byTable.get(s.table) ?? []), ...s.files]));
    }
  }
  if (byTable.size === 0) return undefined;
  const list = [...byTable]
    .map(([table, files]) => {
      if (files.size === 0) return `\`${table}\``;
      const shown = [...files].slice(0, 2).join(", ");
      return `\`${table}\` (${shown}${files.size > 2 ? ` +${files.size - 2} more` : ""})`;
    })
    .join(" · ");
  return `Answered from ${list}`;
}

async function ingestAttachments(message: Message): Promise<string | undefined> {
  const files = (message.attachments ?? []).filter((a) => a.name && SPREADSHEET.test(a.name) && a.fetchData);
  if (files.length === 0) return undefined;
  const lines = await Promise.all(
    files.map(async (file) => {
      try {
        const bytes = new Uint8Array(await file.fetchData!());
        const outcome = await uploadSpreadsheet({ fileName: file.name!, bytes });
        // Same line as a web chat attachment; near-miss notes ("looks like a rent roll, but…") included.
        return formatAttachmentNote(outcome);
      } catch (error) {
        return formatAttachmentNote({ fileName: file.name!, error: error instanceof Error ? error.message : String(error) });
      }
    }),
  );
  return lines.join("\n");
}

async function saveTurn(thread: Thread, state: ConversationState | null, user: string, response: ModelMessage[]) {
  await thread.setState(appendTurn(state, user, response), { replace: true });
}

const globalForHandlers = globalThis as unknown as { __teamsHandlers?: TeamsBot };

/** The bot with handlers attached exactly once per process. */
export function teamsBotWithHandlers(): TeamsBot {
  globalForHandlers.__teamsHandlers ??= registerHandlers(teamsBot());
  return globalForHandlers.__teamsHandlers;
}
