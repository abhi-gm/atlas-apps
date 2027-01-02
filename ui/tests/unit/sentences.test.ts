// Scenario T1. The numbers match the table in tracks/talk/TRACK.md.
// The rules are the same as atlas-server's atlas/voice/text.py, so both ends cut alike.
import { describe, expect, it } from "vitest";
import { SentenceCutter } from "../../src/lib/sentences";

function cut(pieces: string[], longest?: number): string[] {
  const cutter = new SentenceCutter(longest);
  return [...pieces.flatMap((piece) => cutter.feed(piece)), ...cutter.flush()];
}

describe("T1 cutting a streamed answer into sentences", () => {
  const text = "Good evening. The GPU is cool! Shall I check the disk?\nYes";
  const sentences = ["Good evening.", "The GPU is cool!", "Shall I check the disk?", "Yes"];

  it("cuts at . ! ? and line breaks", () => {
    expect(cut([text])).toEqual(sentences);
  });

  it("gives the same result however the text arrives", () => {
    expect(cut([...text])).toEqual(sentences);
  });

  it("gives a sentence as soon as it's complete", () => {
    const cutter = new SentenceCutter();
    expect(cutter.feed("All good.")).toEqual([]); // "All good.5" could still follow
    expect(cutter.feed(" And")).toEqual(["All good."]);
    expect(cutter.flush()).toEqual(["And"]);
    expect(cutter.flush()).toEqual([]);
  });

  it("doesn't cut numbers, abbreviations or list numbers", () => {
    expect(cut(["It is 3.5 degrees, e.g. cold. Dr. Lee agrees."])).toEqual([
      "It is 3.5 degrees, e.g. cold.",
      "Dr. Lee agrees.",
    ]);
    expect(cut(["1. Check the disk"])).toEqual(["1. Check the disk"]);
  });

  it("cuts a very long sentence at a comma or a space, losing nothing", () => {
    const long = "one two three four, ".repeat(30).trim();
    const parts = cut([long], 100);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) expect(part.length).toBeLessThanOrEqual(100);
    expect(parts.join(" ")).toBe(long);
  });
});
