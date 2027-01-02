import { memo } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

export type Entry = {
  key: string;
  role: "user" | "assistant";
  text: string;
  state: "streaming" | "done" | "stopped" | "failed";
  error?: string;
  /** A question that was said, not typed: its answer is read aloud. */
  spoken?: boolean;
};

// An answer is text from a stranger. Raw HTML stays text (never add rehype-raw), pictures are
// dropped because loading one can send data out, and links can't reach back into this page.
const components: Components = {
  a: ({ node: _node, href, children, ...rest }) => {
    if (!href) return <span>{children}</span>; // react-markdown empties unsafe addresses
    if (href.startsWith("#")) return <span>{children}</span>;
    return (
      <a {...rest} href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  },
};
const plugins = [remarkGfm];
const blocked = ["img"];

type Props = { entry: Entry; onRetry?: (key: string) => void };

export const Message = memo(function Message({ entry, onRetry }: Props) {
  if (entry.role === "user") {
    return (
      <div className="message user" data-testid="message-user">
        {entry.text}
      </div>
    );
  }
  return (
    <div className="message assistant">
      {entry.text && (
        <div data-testid="message-assistant">
          <Markdown remarkPlugins={plugins} components={components} disallowedElements={blocked}>
            {entry.text}
          </Markdown>
        </div>
      )}
      {entry.state === "streaming" && !entry.text && (
        <div className="thinking" data-testid="thinking">
          Thinking…
        </div>
      )}
      {entry.state === "stopped" && <div className="note">Stopped.</div>}
      {entry.state === "failed" && (
        <div className="error">
          <span data-testid="message-error" role="alert">
            {entry.error}
          </span>
          {onRetry && (
            <button data-testid="retry" onClick={() => onRetry(entry.key)}>
              Retry
            </button>
          )}
        </div>
      )}
    </div>
  );
});
