import { drawingFor } from "../../hud/registry";
import { useHudState } from "../../hud/store";
import type { Feature } from "../../hud/types";

// Starting point. tracks/track-board/TRACK.md says what belongs here.
function Board() {
  const cards = useHudState((s) => s.cards);
  const focus = useHudState((s) => s.focus);
  return cards.map((card) => {
    const Drawing = drawingFor(card.kind);
    return (
      <article key={card.id} data-testid="card" data-kind={card.kind}>
        <h2>{card.title}</h2>
        {Drawing && <Drawing card={card} item={focus?.id === card.id ? focus.item : null} />}
      </article>
    );
  });
}

export default { id: "board", Board } satisfies Feature;
