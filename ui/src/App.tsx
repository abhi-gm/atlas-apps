import { lazy, Suspense, useCallback, useState } from "react";
import { Chat } from "./components/Chat";
import { TokenGate } from "./components/TokenGate";
import { forgetAll, forgetToken, readToken, saveToken } from "./lib/storage";
import { pageFor } from "./route";

const Hud = lazy(() => import("./hud/Hud"));

export function App() {
  const [token, setToken] = useState(readToken);
  const [page] = useState(() => pageFor(location.pathname, matchMedia("(max-width: 760px)").matches));

  const accept = useCallback((value: string) => {
    saveToken(value);
    setToken(value);
  }, []);
  const revoked = useCallback(() => {
    forgetToken();
    setToken(null);
  }, []);
  const signOut = useCallback(() => {
    forgetAll();
    setToken(null);
  }, []);

  if (!token) return <TokenGate onAccept={accept} />;
  const chat = <Chat key={token} token={token} onRevoked={revoked} onSignOut={signOut} />;
  if (page === "chat") return chat;
  return (
    <Suspense>
      <Hud key={token} token={token} surface={page} onRevoked={revoked} otherwise={chat} />
    </Suspense>
  );
}
