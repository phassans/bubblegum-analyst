import { describe, expect, it } from "vitest";
import { tapbackFor } from "../src/teams/tapback";

describe("Teams tapback", () => {
  it("matches the tone of the message", () => {
    expect(tapbackFor("Thanks, that's perfect")).toBe("heart");
    expect(tapbackFor("haha nice catch")).toBe("heart");
    expect(tapbackFor("lol")).toBe("laugh");
    expect(tapbackFor("Remind me in 2 minutes to check vacancy")).toBe("pin");
    expect(tapbackFor("Tell me when an item drops below its reorder level")).toBe("pin");
    expect(tapbackFor("Yes, go ahead")).toBe("like");
    expect(tapbackFor("ok")).toBe("like");
    expect(tapbackFor("", { hasFile: true })).toBe("eyes");
  });

  it("leaves plain questions alone (the answer is the reply)", () => {
    expect(tapbackFor("What's vacancy by property?")).toBeNull();
    expect(tapbackFor("Is the okra in stock?")).toBeNull();
    expect(tapbackFor("Show the year's NOI trend")).toBeNull();
  });
});
