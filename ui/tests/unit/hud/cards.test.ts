import { expect, test } from "vitest";
import { readCard, webAddress } from "../../../src/hud/cards";

const steps = { id: "a", kind: "steps", title: "T", data: { steps: [{ title: "One", body: "b" }] } };

test("a good card comes through, with every field filled in", () => {
  expect(readCard(steps)).toEqual(steps);
  const note = readCard({ id: "n", kind: "note", title: "N", data: { markdown: "hi" } });
  expect(note?.data).toEqual({ markdown: "hi", sources: [] });
});

test.each([
  null,
  "text",
  {},
  { ...steps, id: "" },
  { ...steps, kind: "hologram" },
  { ...steps, kind: "constructor" },
  { ...steps, data: null },
  { ...steps, data: { steps: [] } },
  { ...steps, data: { steps: [{ title: 4 }] } },
  { id: "c", kind: "chart", title: "", data: { type: "pie", series: [{ name: "a", points: [[1, 2]] }] } },
  { id: "c", kind: "chart", title: "", data: { type: "bar", series: [{ name: "a", points: [[1, null]] }] } },
  { id: "q", kind: "quiz", title: "", data: { question: "?", options: ["a", "b"], answer: 2 } },
  { id: "t", kind: "table", title: "", data: { columns: ["a", "b"], rows: [["only one"]] } },
  { id: "d", kind: "diagram", title: "", data: { nodes: [{ id: "a", label: "A" }], edges: [{ from: "a", to: "b" }] } },
])("a broken card is refused, not half shown: %j", (raw) => {
  expect(readCard(raw)).toBeNull();
});

test("only web addresses become links", () => {
  expect(webAddress("https://example.com/a")).toBe("https://example.com/a");
  for (const bad of ["javascript:alert(1)", "data:text/html,x", "file:///etc", "nope", 3]) {
    expect(webAddress(bad)).toBe("");
  }
});
