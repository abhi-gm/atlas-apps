import { useState } from "react";
import type { Session } from "../lib/api";

type Props = {
  sessions: Session[];
  activeId: string;
  open: boolean;
  onNew: () => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
};

export function ChatList({ sessions, activeId, open, onNew, onOpen, onDelete }: Props) {
  const [asking, setAsking] = useState("");

  return (
    <nav className={open ? "chats open" : "chats"} aria-label="Conversations">
      <button data-testid="new-chat" onClick={onNew}>
        New chat
      </button>
      <ul>
        {sessions.map((session) => (
          <li
            key={session.id}
            data-testid="chat-row"
            className={session.id === activeId ? "active" : undefined}
          >
            <button
              className="title"
              data-testid="chat-item"
              aria-current={session.id === activeId}
              onClick={() => onOpen(session.id)}
            >
              {session.title}
            </button>
            {asking === session.id ? (
              <>
                <button
                  className="danger"
                  data-testid="confirm-delete"
                  onClick={() => onDelete(session.id)}
                >
                  Delete
                </button>
                <button onClick={() => setAsking("")}>Keep</button>
              </>
            ) : (
              <button
                data-testid="delete-chat"
                aria-label={`Delete ${session.title}`}
                onClick={() => setAsking(session.id)}
              >
                ×
              </button>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}
