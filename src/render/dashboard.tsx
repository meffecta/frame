import { Color } from "../device/spec";
import { Blank } from "../kit/ui";
import { type Placed, type Placement, place } from "../layout/engine";
import type { Answers } from "../sources/collect";
import { widgetFor } from "../widgets/index";
import type { RenderContext } from "./context";
import { drawWidget } from "./draw";
import { sharedText } from "./i18n";
import { type RenderAssets, renderSvg } from "./renderer";

export interface Notice {
  text: string;
  color?: string;
}

interface Board {
  ctx: RenderContext;
  answers: Answers;
  notices: Notice[];
  /** There is a photo behind: leave out the white paper (see ground.ts). */
  photo: boolean;
  assets: RenderAssets;
}

/**
 * The board as SVG. A widget that fails gets a message in its box and the
 * rest is drawn as usual. `broken` says which ones, and how they failed.
 */
export async function drawBoard(board: Board): Promise<{ svg: string; broken: string[] }> {
  const { ctx, assets } = board;
  const placement = place(ctx.layout);
  const broken = new Map<Placed, string>();
  try {
    return { svg: await renderSvg(<Dashboard {...board} placement={placement} broken={broken} />, assets, ctx), broken: [] };
  } catch (e) {
    // Satori draws everything in one go and does not say where it went wrong, so try them one by one.
    for (const p of placement.placed) {
      try {
        await renderSvg(<Cell {...board} p={p} broken={broken} />, assets, ctx);
      } catch (e) {
        broken.set(p, e instanceof Error ? e.message : String(e));
      }
    }
    if (broken.size === 0) throw e;
  }
  const list = [...broken].map(([{ widget }, message]) => `the ${widget.type} widget failed: ${message.split("\n")[0].slice(0, 200)}`);
  for (const text of list) console.error(text);
  const notices = [...board.notices, ...list.map((text) => ({ text }))];
  return {
    svg: await renderSvg(<Dashboard {...board} notices={notices} placement={placement} broken={broken} />, assets, ctx),
    broken: list,
  };
}

/**
 * The whole image: every widget of the layout in its own box, thin rules
 * between rows that ask for one, and problems in the bottom margin.
 *
 * Satori supports a flexbox subset of CSS: any element with more than one
 * child needs display:flex. Use only the colours in `Color`; anything else is
 * snapped to the nearest panel colour.
 */
function Dashboard({ placement, broken, ...board }: Board & { placement: Placement; broken: Map<Placed, string> }) {
  const { ctx, notices, photo } = board;
  const { layout, width, height } = ctx;
  const footerH = 26;
  const footerTop = height - Math.max(footerH + 4, Math.round((layout.margin + footerH) / 2));
  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        width,
        height,
        ...(photo ? {} : { backgroundColor: Color.white }),
        color: Color.black,
        fontFamily: ctx.font,
      }}
    >
      {placement.placed.map((p) => (
        <Cell {...board} p={p} broken={broken} />
      ))}
      {placement.rules.map((y) => (
        <div
          style={{
            position: "absolute",
            left: layout.margin,
            top: y - 1,
            width: width - 2 * layout.margin,
            height: 2,
            backgroundColor: Color.black,
          }}
        />
      ))}
      {notices.length > 0 ? (
        <div
          style={{
            position: "absolute",
            left: layout.margin,
            top: footerTop,
            width: width - 2 * layout.margin,
            height: footerH,
            display: "flex",
            alignItems: "center",
            overflow: "hidden",
            whiteSpace: "nowrap",
            backgroundColor: Color.white,
            fontSize: 20,
            fontWeight: 500,
          }}
        >
          {notices.map((n) => (
            <div style={{ color: n.color ?? Color.black, marginRight: 26, flexShrink: 0 }}>{n.text}</div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** How far in a sheet's own drawing starts on a photo, so that there is paper all around it. */
const EDGE = 16;

function Cell({ p: outer, ctx, answers, photo, broken }: Board & { p: Placed; broken: Map<Placed, string> }) {
  const edge = photo && widgetFor(outer.widget.type).surface === "sheet" ? EDGE : 0;
  const { x, y, w, h } = inside(outer.rect, edge);
  const p = { ...outer, rect: { x, y, w, h } };
  return (
    <div style={{ position: "absolute", left: x, top: y, width: w, height: h, display: "flex", overflow: "hidden" }}>
      {broken.has(outer) ? (
        <Blank title={sharedText(widgetFor(p.widget.type).name, ctx.t)} text={ctx.t.broken} />
      ) : (
        (drawWidget(p, ctx, answers) as never)
      )}
    </div>
  );
}

const inside = ({ x, y, w, h }: Placed["rect"], by: number): Placed["rect"] => ({
  x: x + by,
  y: y + by,
  w: Math.max(0, w - 2 * by),
  h: Math.max(0, h - 2 * by),
});
