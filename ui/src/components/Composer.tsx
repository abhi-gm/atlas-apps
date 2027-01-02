import { useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";

type Props = {
  busy: boolean;
  disabled: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
  mic?: ReactNode;
};

export function Composer({ busy, disabled, onSend, onStop, mic }: Props) {
  const [text, setText] = useState("");
  const ready = !busy && !disabled && text.trim() !== "";

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!ready) return;
    onSend(text);
    setText("");
  }

  function keyDown(event: KeyboardEvent) {
    // While composing, Enter picks a word. It doesn't send half of one.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  }

  return (
    <form className="composer" onSubmit={submit}>
      <label htmlFor="composer" className="hidden">
        Message to JARVIS
      </label>
      <textarea
        id="composer"
        data-testid="composer"
        rows={2}
        maxLength={8000}
        placeholder="Ask JARVIS…"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={keyDown}
      />
      {mic}
      {busy ? (
        // key: otherwise React reuses the button, and the same click submits the form
        <button key="stop" type="button" data-testid="stop" onClick={onStop}>
          Stop
        </button>
      ) : (
        <button key="send" type="submit" data-testid="send" disabled={!ready}>
          Send
        </button>
      )}
    </form>
  );
}
