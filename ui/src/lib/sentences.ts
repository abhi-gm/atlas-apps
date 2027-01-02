// Cuts a streamed answer into sentences. A port of SentenceCutter in atlas-server's
// atlas/voice/text.py, so both ends cut alike.

const ABBREVIATIONS = new Set(
  "dr. mr. mrs. ms. prof. sr. jr. st. mt. vs. e.g. i.e. etc. approx. fig.".split(" "),
);

/** Where the first real sentence ends: a line break, or . ! ? followed by a space. */
function firstEnd(text: string): number | undefined {
  for (const end of text.matchAll(/\n|[.!?]+["'”’)\]]*(?=\s)/g)) {
    const at = end.index + end[0].length;
    if (end[0] === "\n" || isRealEnd(text.slice(0, at))) return at;
  }
  return undefined;
}

function isRealEnd(before: string): boolean {
  if (/^\d+\.*$/.test(before.trim())) return false; // "1." at the start of a list line
  const last = before.trim().split(/\s+/).at(-1) ?? "";
  return !ABBREVIATIONS.has(last.replace(/^["'“‘([*_]+/, "").toLowerCase());
}

/** Where to cut a sentence that's too long: a late comma, else a space. */
function pause(text: string, longest: number): number {
  const head = text.slice(0, longest + 1);
  let comma = 0;
  for (const m of head.slice(0, longest).matchAll(/,(?=\s)/g)) comma = m.index + 1;
  if (comma > Math.floor(longest / 2)) return comma;
  let space = 0;
  for (const m of head.matchAll(/\s/g)) space = m.index;
  return space || comma || longest;
}

export class SentenceCutter {
  #longest: number;
  #waiting = "";

  constructor(longest = 240) {
    this.#longest = longest;
  }

  feed(piece: string): string[] {
    this.#waiting += piece;
    const sentences: string[] = [];
    for (;;) {
      this.#waiting = this.#waiting.trimStart();
      let cut = firstEnd(this.#waiting);
      if (cut === undefined || this.#waiting.slice(0, cut).trimEnd().length > this.#longest) {
        if (this.#waiting.length <= this.#longest) return sentences;
        cut = pause(this.#waiting, this.#longest);
      }
      sentences.push(this.#waiting.slice(0, cut).trimEnd());
      this.#waiting = this.#waiting.slice(cut);
    }
  }

  flush(): string[] {
    const rest = this.#waiting.trim();
    this.#waiting = "";
    return rest ? [rest] : [];
  }
}
