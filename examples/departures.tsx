/**
 * A complete example for docs/extending.md: a source and a widget that shows
 * what it knows. It is tested like the real ones, but not part of the frame.
 */
import { Color, defineSource, defineWidget, Empty, HEAD_H, heading, Label, LINE_H, Line, T, TIME_W, z } from "../src/kit";

interface Departure {
  line: string;
  to: string;
  /** Local HH:MM. */
  time: string;
  cancelled: boolean;
}

/** Belongs in src/sources/departures.ts. */
export const departures = defineSource({
  id: "departures",
  name: { en: "Departures", sv: "Avgångar" },
  settings: {
    DEPARTURES_KEY: z.string().describe("Key from transit.example."),
  },
  async load({ fetch, settings }, { stop }: { stop: string }): Promise<Departure[]> {
    const res = await fetch(`https://transit.example/stops/${encodeURIComponent(stop)}`, {
      headers: { Authorization: `Bearer ${settings.DEPARTURES_KEY}` },
    });
    if (!res.ok) throw new Error(`transit.example HTTP ${res.status}`);
    const body = (await res.json()) as { departures: Departure[] };
    return body.departures;
  },
});

/** Belongs in src/widgets/departures.tsx, with a line in src/widgets/index.ts. */
export const departuresWidget = defineWidget({
  type: "departures",
  name: "Departures",
  group: "Home",
  description: "The next buses and trains from a stop.",
  options: {
    title: heading("'Avgångar' / 'Departures'"),
    stop: z.string().min(1).max(40).describe("Name of the stop."),
  },
  sample: { stop: "Central" },
  needs: (options) => ({ next: departures({ stop: options.stop }) }),
  row: { height: 236 },
  words: {
    en: { heading: "Departures", none: "Nothing leaves today" },
    sv: { heading: "Avgångar", none: "Inga fler avgångar i dag" },
  },
  render({ options, data, rect, t }) {
    const shown = data.next.slice(0, Math.floor((rect.h - HEAD_H) / LINE_H));
    return (
      <div style={{ display: "flex", flexDirection: "column", width: rect.w, height: rect.h }}>
        <Label text={options.title ?? t.heading} />
        {shown.length === 0 ? <Empty text={t.none} /> : null}
        {shown.map((d) => (
          <div style={{ display: "flex", alignItems: "center", height: LINE_H }}>
            <div style={{ width: TIME_W, fontSize: T.body, color: d.cancelled ? Color.red : Color.black }}>{d.time}</div>
            <Line text={`${d.line} ${d.to}`} />
          </div>
        ))}
      </div>
    );
  },
});
