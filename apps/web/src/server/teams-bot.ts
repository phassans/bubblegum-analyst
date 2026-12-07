import "server-only";
import { createAnalystAgent } from "@bubblegum/core/agent";
import { uploadSpreadsheet } from "@bubblegum/core/catalog";
import { env } from "@bubblegum/core/config";
import { upsertDestination } from "@bubblegum/core/delivery";
import { FINDING_FEEDBACK_ACTION, goalService, parseFeedbackValue, patrolCardForGoal } from "@bubblegum/core/goals";
import { appendTurn, historyOf, teamsBot, type ConversationState, type TeamsBot } from "@bubblegum/core/teams";
import type { ModelMessage } from "ai";
import type { Message, Thread } from "chat";

const SPREADSHEET = /\.(xlsx|xls|csv|tsv)$/i;

/**
 * Teams behaviour: every DM goes to the same analyst agent as the web chat.
 * Each conversation is registered as a destination, so schedules created here
 * deliver back to this chat. Spreadsheets attached in Teams are ingested too.
 */
function registerHandlers(bot: TeamsBot): TeamsBot {
  bot.onDirectMessage(async (thread, message) => {
    const destination = await upsertDestination("teams", thread.channelId, message.author.fullName || "Teams user");
    await thread.startTyping();

    const uploadNote = await ingestAttachments(message);
    const text = [message.text, uploadNote].filter(Boolean).join("\n\n");
    if (!text) return;

    const state = (await thread.state) as ConversationState | null;
    const agent = createAnalystAgent({
      destination,
      channel: "teams",
      timezone: env().DEFAULT_TIMEZONE,
      now: new Date(),
    });
    const result = await agent.stream({
      messages: [...historyOf(state), { role: "user", content: text }],
      abortSignal: thread.signal,
    });
    await thread.post(result.fullStream);
    await saveTurn(thread, state, text, await result.responseMessages);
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
      await event.thread
        ?.post(`Sorry, I couldn't record that. You can mark it on the Patrol page: ${env().APP_URL.replace(/\/+$/, "")}/patrol?tab=findings&finding=${parsed.findingId}`)
        .catch(() => {});
    }
  });
  return bot;
}

async function ingestAttachments(message: Message): Promise<string | undefined> {
  const files = (message.attachments ?? []).filter((a) => a.name && SPREADSHEET.test(a.name) && a.fetchData);
  if (files.length === 0) return undefined;
  const lines = await Promise.all(
    files.map(async (file) => {
      try {
        const bytes = new Uint8Array(await file.fetchData!());
        const outcome = await uploadSpreadsheet({ fileName: file.name!, bytes });
        return `[Uploaded ${outcome.fileName}: ${outcome.summary}]`;
      } catch (error) {
        return `[Could not read ${file.name}: ${error instanceof Error ? error.message : String(error)}]`;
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
