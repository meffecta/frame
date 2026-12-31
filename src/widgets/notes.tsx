import { defineWidget, Empty, HEAD_H, heading, Label, LINE_H, T, z } from "../kit";
import { notesForAll } from "../render/board";

/** Notes for everyone, set through the API. */
export const notes = defineWidget({
  type: "notes",
  name: "Notes",
  group: "Family",
  description:
    "Notes for everyone, and recurring ones on their day and the day before (notes for one person appear in that person's row instead).",
  options: {
    title: heading("'Kom ihåg' / 'Remember'"),
    max: z
      .number()
      .int()
      .min(1)
      .max(8)
      .default(3)
      .describe("Most notes to show. Fewer are shown if the box is short.")
      .meta({ title: "At most" }),
  },
  agents: true,
  row: { height: 192 },
  words: {
    en: { heading: "Remember", none: "Nothing to remember" },
    sv: { heading: "Kom ihåg", none: "Inget att komma ihåg" },
    nb: { heading: "Husk", none: "Ingenting å huske" },
    de: { heading: "Nicht vergessen", none: "Nichts zu merken" },
  },
  render({ options, rect, ctx, t }) {
    const notes = notesForAll(ctx);
    const lineH = 38;
    const perLine = Math.max(8, Math.floor(rect.w / (T.body * 0.54)));
    let room = Math.floor((rect.h - HEAD_H) / lineH);
    const shown: { text: string; lines: number }[] = [];
    for (const note of notes.slice(0, options.max)) {
      const lines = Math.min(2, Math.ceil(note.length / perLine));
      if (lines > room) break;
      room -= lines;
      shown.push({ text: note, lines });
    }
    return (
      <div style={{ display: "flex", flexDirection: "column", width: rect.w, height: rect.h, overflow: "hidden" }}>
        <Label text={options.title ?? t.heading} />
        {notes.length === 0 ? <Empty text={t.none} /> : null}
        {shown.map((n) => (
          <div
            style={{ display: "flex", alignItems: "flex-start", height: n.lines * lineH, marginBottom: LINE_H - lineH, overflow: "hidden" }}
          >
            <div style={{ flexGrow: 1, width: 0, fontSize: T.body, fontWeight: 400, lineHeight: `${lineH}px` }}>{n.text}</div>
          </div>
        ))}
      </div>
    );
  },
});
