import { type FormEvent, useState } from "react";
import { useHud } from "../../hud/context";
import { phaseOf, useHudState } from "../../hud/store";
import type { Feature } from "../../hud/types";

// Starting point. tracks/track-panels/TRACK.md says what belongs here.
function Line() {
  const { engine } = useHud();
  const [words, setWords] = useState("");
  const phase = useHudState(phaseOf);
  const last = useHudState((s) => s.turns.at(-1));
  const problem = useHudState((s) => s.problem);
  function submit(event: FormEvent) {
    event.preventDefault();
    void engine.ask(words);
    setWords("");
  }
  return (
    <form onSubmit={submit}>
      <p data-testid="answer">{last?.answer}</p>
      {problem && <p role="alert">{problem}</p>}
      <input data-testid="ask" aria-label="Ask Atlas" value={words} onChange={(e) => setWords(e.target.value)} />
      <button type="button" data-testid="talk" onClick={() => void engine.talk()}>
        Talk ({phase})
      </button>
    </form>
  );
}

export default {
  id: "panels",
  panels: [{ id: "line", region: "bottom", order: 10, Component: Line }],
} satisfies Feature;
