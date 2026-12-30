import { Color, capitalize, defineWidget, Empty, FROM, HEAD_H, heading, Label, LINE_H, Line, T, z } from "../kit";

/** A named list, in one or two columns of tick boxes. */
export const list = defineWidget({
  type: "list",
  name: "List",
  group: "Family",
  description: "One of the lists under Content, for example the shopping list.",
  options: {
    list: z
      .string()
      .regex(/^[a-z0-9-]{1,32}$/)
      .default("shopping")
      .describe("Which list to show.")
      .meta({ title: "Which list", [FROM]: "lists" }),
    title: heading("the list's own title"),
  },
  agents: true,
  row: { height: 240 },
  words: {
    en: { shopping: "Shopping", none: "The list is empty" },
    sv: { shopping: "Att handla", none: "Listan är tom" },
    nb: { shopping: "Handleliste", none: "Listen er tom" },
    de: { shopping: "Einkaufen", none: "Die Liste ist leer" },
  },
  render({ options, rect, ctx, t }) {
    const list = ctx.state.lists[options.list];
    const title = options.title ?? list?.title ?? (options.list === "shopping" ? t.shopping : capitalize(options.list.replace(/-/g, " ")));
    const items = list?.items ?? [];
    const lineH = LINE_H;
    const cols = rect.w >= 520 ? 2 : 1;
    const rows = Math.max(1, Math.floor((rect.h - HEAD_H) / lineH));
    const room = rows * cols;
    const shown = items.length > room ? items.slice(0, room - 1) : items;
    const more = items.length - shown.length;
    const cells = [...shown.map((text) => ({ text, more: false })), ...(more > 0 ? [{ text: t.more(more), more: true }] : [])];
    const columns = Array.from({ length: cols }, (_, c) => cells.slice(c * rows, (c + 1) * rows));
    return (
      <div style={{ display: "flex", flexDirection: "column", width: rect.w, height: rect.h, overflow: "hidden" }}>
        <Label text={title} />
        {items.length === 0 ? <Empty text={t.none} /> : null}
        <div style={{ display: "flex" }}>
          {columns.map((col, c) => (
            <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, flexBasis: 0, marginLeft: c === 0 ? 0 : 20 }}>
              {col.map((cell) => (
                <div style={{ display: "flex", alignItems: "center", height: lineH }}>
                  {cell.more ? null : (
                    <div style={{ width: 22, height: 22, marginRight: 16, flexShrink: 0, border: `2px solid ${Color.black}` }} />
                  )}
                  <Line text={cell.text} size={T.body} weight={cell.more ? 500 : 400} />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    );
  },
});
