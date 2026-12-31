import { useState, type FormEvent } from "react";
import { AtlasApi, AtlasError } from "../lib/api";

export function TokenGate({ onAccept }: { onAccept: (token: string) => void }) {
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState("");
  const [checking, setChecking] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const token = value.trim();
    if (!token || checking) return;
    setChecking(true);
    setProblem("");
    try {
      await new AtlasApi(token).status(); // check before saving
      onAccept(token);
    } catch (error) {
      setChecking(false);
      setProblem(
        error instanceof AtlasError && error.code !== "unauthorized"
          ? error.message
          : "Atlas doesn't know that token.",
      );
    }
  }

  return (
    <main className="gate">
      <form onSubmit={submit}>
        <h1>ATLAS</h1>
        <label htmlFor="token">Device token</label>
        <input
          id="token"
          data-testid="token-input"
          type="password"
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button data-testid="token-save" type="submit" disabled={checking || !value.trim()}>
          {checking ? "Checking…" : "Connect"}
        </button>
        {problem && (
          <p role="alert" className="error">
            {problem}
          </p>
        )}
      </form>
    </main>
  );
}
