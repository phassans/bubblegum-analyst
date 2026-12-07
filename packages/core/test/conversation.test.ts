import type { ModelMessage } from "ai";
import { describe, expect, it } from "vitest";
import { appendTurn, historyOf } from "../src/teams/conversation";

const reply = (text: string): ModelMessage[] => [{ role: "assistant", content: text }];

describe("Teams conversation memory", () => {
  it("keeps turns in order with the user message before each response", () => {
    const state = appendTurn(appendTurn(null, "q1", reply("a1")), "q2", reply("a2"));
    expect(historyOf(state).map((m) => m.content)).toEqual(["q1", "a1", "q2", "a2"]);
  });

  it("drops the oldest turns when stored history gets too large", () => {
    const big = "x".repeat(50_000);
    let state = null;
    for (let i = 0; i < 5; i++) state = appendTurn(state, `q${i}`, reply(big));
    expect(state!.turns!.length).toBeLessThan(5);
    expect(state!.turns!.at(-1)!.user).toBe("q4");
  });

  it("reads history saved in the older text-only format", () => {
    expect(historyOf({ history: reply("old") })).toHaveLength(1);
  });
});
