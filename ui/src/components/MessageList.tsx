import { useLayoutEffect, useRef } from "react";
import { Message, type Entry } from "./Message";

type Props = { entries: Entry[]; turn: number; onRetry?: (key: string) => void };

export function MessageList({ entries, turn, onRetry }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const stick = useRef(true); // follow new text, unless the person scrolled up
  const lastTop = useRef(0);
  const lastTurn = useRef(turn);

  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    if (lastTurn.current !== turn) {
      lastTurn.current = turn;
      stick.current = true;
    } else if (el.scrollTop < lastTop.current - 2) {
      stick.current = false; // scrolled up, and the scroll event hasn't arrived yet
    }
    if (stick.current) el.scrollTop = el.scrollHeight;
    lastTop.current = el.scrollTop;
  }, [entries, turn]);

  const lastKey = entries.at(-1)?.key;
  return (
    <div
      ref={list}
      className="messages"
      data-testid="messages"
      aria-live="polite"
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        lastTop.current = el.scrollTop;
      }}
    >
      {entries.map((entry) => (
        <Message
          key={entry.key}
          entry={entry}
          onRetry={entry.key === lastKey ? onRetry : undefined}
        />
      ))}
    </div>
  );
}
