// Everything the page keeps on this device.
const TOKEN = "atlas.token";
const SESSION = "atlas.session";

export const readToken = () => localStorage.getItem(TOKEN);
export const saveToken = (token: string) => localStorage.setItem(TOKEN, token);
export const forgetToken = () => localStorage.removeItem(TOKEN);
export const readSession = () => localStorage.getItem(SESSION);
export const saveSession = (id: string) => localStorage.setItem(SESSION, id);

export function forgetAll(): void {
  localStorage.removeItem(TOKEN);
  localStorage.removeItem(SESSION);
}

/** A new conversation id. randomUUID needs https or localhost, which is how the page is served. */
export const newSessionId = () => `web-${crypto.randomUUID()}`;
