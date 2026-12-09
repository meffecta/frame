import { Color, HEIGHT, WIDTH } from "../device/spec";
import { type Placed, place } from "../layout/engine";
import type { WidgetType } from "../layout/schema";
import type { RenderContext } from "./context";
import { renderers } from "./widgets/index";
import type { WidgetRenderer } from "./widgets/ui";

/**
 * The whole 1200x1600 image: every widget of the layout in its own box, thin
 * rules between rows that ask for one, and problems in the bottom margin.
 *
 * Satori supports a flexbox subset of CSS: any element with more than one
 * child needs display:flex. Use only the colours in `Color`; anything else is
 * snapped to the nearest panel colour.
 */
export function Dashboard({ ctx, notices }: { ctx: RenderContext; notices: { text: string; color?: string }[] }) {
  const { layout } = ctx;
  const { placed, rules } = place(layout);
  const footerH = 26;
  const footerTop = HEIGHT - Math.max(footerH + 4, Math.round((layout.margin + footerH) / 2));
  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        width: WIDTH,
        height: HEIGHT,
        backgroundColor: Color.white,
        color: Color.black,
        fontFamily: ctx.font,
      }}
    >
      {placed.map((p) => (
        <div
          style={{
            position: "absolute",
            left: p.rect.x,
            top: p.rect.y,
            width: p.rect.w,
            height: p.rect.h,
            display: "flex",
            overflow: "hidden",
          }}
        >
          {draw(p, ctx)}
        </div>
      ))}
      {rules.map((y) => (
        <div
          style={{
            position: "absolute",
            left: layout.margin,
            top: y - 1,
            width: WIDTH - 2 * layout.margin,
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
            width: WIDTH - 2 * layout.margin,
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

function draw(p: Placed, ctx: RenderContext) {
  const render = renderers[p.widget.type] as WidgetRenderer<WidgetType>;
  return render({ opts: p.widget, rect: p.rect, ctx }) as never;
}
