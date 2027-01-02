// Turns whatever arrived into a card that fits the contract, or null. Nothing after this has to check.
import type { Card, Icon, Kind, Source } from "./types";

type Raw = Record<string, unknown>;
const ICONS = ["clear", "cloud", "rain", "snow", "storm", "fog", "night"];

class Unfit extends Error {}
const need = (ok: boolean): void => {
  if (!ok) throw new Unfit();
};
const object = (value: unknown): Raw => {
  need(typeof value === "object" && value !== null && !Array.isArray(value));
  return value as Raw;
};
const text = (value: unknown): string => {
  need(typeof value === "string");
  return value as string;
};
const words = (value: unknown): string => {
  need(typeof value === "string" && value.trim() !== "");
  return value as string;
};
const optional = (value: unknown): string => (typeof value === "string" ? value : "");
const number = (value: unknown): number => {
  need(typeof value === "number" && Number.isFinite(value));
  return value as number;
};
const list = <T>(value: unknown, read: (item: unknown) => T, least = 0): T[] => {
  need(Array.isArray(value) && value.length >= least);
  return (value as unknown[]).map(read);
};
const icon = (value: unknown): Icon => {
  need(ICONS.includes(value as string));
  return value as Icon;
};

/** The address if it's a web page, otherwise "". Keeps `javascript:` and friends out of links. */
export function webAddress(value: unknown): string {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
}

const source = (value: unknown): Source => {
  const raw = object(value);
  return {
    title: words(raw.title),
    url: webAddress(raw.url),
    site: optional(raw.site),
    snippet: optional(raw.snippet),
    published_at: typeof raw.published_at === "string" ? raw.published_at : null,
  };
};

const readers: { [K in Kind]: (data: Raw) => Extract<Card, { kind: K }>["data"] } = {
  sources: (d) => ({ query: optional(d.query), items: list(d.items, source) }),
  steps: (d) => ({
    steps: list(
      d.steps,
      (value) => {
        const step = object(value);
        return { title: words(step.title), body: optional(step.body) };
      },
      1,
    ),
  }),
  diagram: (d) => {
    const nodes = list(
      d.nodes,
      (value) => {
        const node = object(value);
        return { id: words(node.id), label: words(node.label) };
      },
      1,
    );
    const known = new Set(nodes.map((node) => node.id));
    need(known.size === nodes.length);
    const edges = list(d.edges, (value) => {
      const edge = object(value);
      need(known.has(text(edge.from)) && known.has(text(edge.to)));
      return { from: text(edge.from), to: text(edge.to), label: optional(edge.label) };
    });
    return { nodes, edges };
  },
  chart: (d) => {
    need(d.type === "line" || d.type === "area" || d.type === "bar");
    return {
      type: d.type as "line" | "area" | "bar",
      x_label: optional(d.x_label),
      unit: optional(d.unit),
      series: list(
        d.series,
        (value) => {
          const series = object(value);
          const points = list(series.points, (pair): [number, number] => {
            need(Array.isArray(pair) && pair.length === 2);
            const [x, y] = pair as unknown[];
            return [number(x), number(y)];
          }, 1);
          return { name: words(series.name), points };
        },
        1,
      ),
    };
  },
  table: (d) => {
    const columns = list(d.columns, text, 1);
    const rows = list(d.rows, (row) => list(row, text));
    need(rows.every((row) => row.length === columns.length));
    return { columns, rows };
  },
  timeline: (d) => ({
    items: list(
      d.items,
      (value) => {
        const item = object(value);
        return { when: words(item.when), title: words(item.title), body: optional(item.body) };
      },
      1,
    ),
  }),
  stats: (d) => ({
    items: list(
      d.items,
      (value) => {
        const item = object(value);
        return { label: words(item.label), value: text(item.value), unit: optional(item.unit) };
      },
      1,
    ),
  }),
  code: (d) => ({ language: optional(d.language), code: words(d.code) }),
  quiz: (d) => {
    const options = list(d.options, words, 2);
    const answer = number(d.answer);
    need(Number.isInteger(answer) && answer >= 0 && answer < options.length);
    return { question: words(d.question), options, answer, why: optional(d.why) };
  },
  weather: (d) => ({
    city: optional(d.city),
    temp_c: number(d.temp_c),
    summary: optional(d.summary),
    icon: icon(d.icon),
    days: list(d.days, (value) => {
      const day = object(value);
      return {
        day: words(day.day),
        hi_c: number(day.hi_c),
        lo_c: number(day.lo_c),
        icon: icon(day.icon),
      };
    }),
  }),
  note: (d) => ({
    markdown: words(d.markdown),
    sources: d.sources === undefined ? [] : list(d.sources, source),
  }),
};

export function readCard(raw: unknown): Card | null {
  try {
    const card = object(raw);
    const kind = text(card.kind);
    need(Object.hasOwn(readers, kind));
    const id = words(card.id);
    const data = readers[kind as Kind](object(card.data));
    return { id, kind, title: optional(card.title), data } as Card;
  } catch (error) {
    if (error instanceof Unfit) return null;
    throw error;
  }
}
