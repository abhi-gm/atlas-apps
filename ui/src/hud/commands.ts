// What works without any feature. Features add their own with `commands`.
import { phaseOf } from "./store";
import type { Command } from "./types";

export const baseCommands: Command[] = [
  {
    id: "talk",
    title: "Talk",
    key: " ",
    run: ({ engine, store }) => {
      const { listening } = store.getState();
      if (listening === "open") engine.sendRecording();
      else if (listening === "no") void engine.talk();
    },
  },
  {
    id: "stop",
    title: "Stop",
    key: "Escape",
    say: ["stop", "be quiet", "never mind"],
    run: ({ engine, store }) => {
      const phase = phaseOf(store.getState());
      if (phase === "idle") engine.look("home");
      engine.cancelListening();
      engine.stop();
    },
  },
  {
    id: "home",
    title: "Clear the screen",
    key: "h",
    say: ["clear the screen", "go home", "close everything"],
    run: ({ engine }) => engine.look("home"),
  },
  {
    id: "board",
    title: "Back to the cards",
    key: "b",
    say: ["show the board", "show the cards"],
    run: ({ engine, store }) => store.getState().cards.length && engine.look("board"),
  },
  {
    id: "memory",
    title: "Memory",
    key: "m",
    say: ["show me your memory", "show your memory", "open your memory", "show me your brain"],
    run: ({ engine, store }) =>
      engine.look(store.getState().view === "memory" ? "home" : "memory"),
  },
  {
    id: "ultron",
    title: "Ultron / JARVIS",
    key: "u",
    say: ["ultron", "ultron mode"],
    run: ({ store }) =>
      store.setState((s) => ({ look: s.look === "ultron" ? "jarvis" : "ultron" })),
  },
  {
    id: "jarvis",
    title: "JARVIS",
    say: ["jarvis mode", "back to jarvis"],
    run: ({ store }) => store.setState({ look: "jarvis" }),
  },
  {
    id: "new",
    title: "New conversation",
    key: "n",
    say: ["new conversation", "start over"],
    run: ({ engine }) => engine.newConversation(),
  },
  {
    id: "privacy",
    title: "Privacy mode",
    key: "p",
    say: ["privacy mode", "stop listening"],
    run: ({ engine, store }) => engine.setPrivacy(!store.getState().privacy),
  },
  {
    id: "aloud",
    title: "Read answers aloud",
    key: "a",
    run: ({ store }) => store.setState((s) => ({ readAloud: !s.readAloud })),
  },
  {
    id: "sleep",
    title: "Sleep",
    say: ["go to sleep", "good night", "goodnight"],
    run: ({ engine }) => engine.sleep(),
  },
];
