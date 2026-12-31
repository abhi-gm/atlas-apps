import { useCallback, useState } from "react";
import { Chat } from "./components/Chat";
import { TokenGate } from "./components/TokenGate";
import { forgetAll, forgetToken, readToken, saveToken } from "./lib/storage";

export function App() {
  const [token, setToken] = useState(readToken);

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
  return <Chat key={token} token={token} onRevoked={revoked} onSignOut={signOut} />;
}
