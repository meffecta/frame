import { Color, type ColorName } from "../device/spec";
import type { RenderContext } from "../render/context";
import { TIGHTENING } from "../render/fonts";
import { weatherIconUri } from "../render/icons";
import type { WeatherDay } from "../sources/weather";

/** Type scale: these sizes and no others in between. Nothing below 22 px survives one-bit rendering well. */
export const T = {
  small: 25,
  body: 28,
  display: 104,
};

export const HEAD_H = 50;
export const LINE_H = 46;
/** Room for "18:00" and the space after it. Times share one column wherever they stand. */
export const TIME_W = 88;

/** Letter spacing for large type: closer by this share of its size, as far as the typeface allows. */
export function tight(size: number, by: number, ctx: RenderContext): number {
  return -size * by * TIGHTENING[ctx.font];
}

/** Section heading. */
export function Label({ text, color, height = HEAD_H }: { text: string; color?: string; height?: number }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-start", height, flexShrink: 0 }}>
      <div style={{ fontSize: T.small, fontWeight: 600, color: color ?? Color.black, whiteSpace: "nowrap" }}>{text}</div>
    </div>
  );
}

export const FACTS_H = 48;

/** The line under a large figure: a few short facts, the first one in bold. The last ones go if there is no room. */
export function Facts({ facts, width, quiet }: { facts: string[]; width: number; quiet?: boolean }) {
  const gap = 22;
  const est = (list: string[]) => list.reduce((sum, f) => sum + f.length * 13.4 + gap, -gap); // text cannot be measured before layout
  const shown = facts.filter((_, i) => i === 0 || est(facts.slice(0, i + 1)) <= width);
  return (
    <div style={{ display: "flex", alignItems: "flex-end", height: FACTS_H, fontSize: T.small, lineHeight: 1.3, whiteSpace: "nowrap" }}>
      {shown.map((f, i) => (
        <div style={{ marginLeft: i === 0 ? 0 : gap, fontWeight: i === 0 && !quiet ? 600 : 400 }}>{f}</div>
      ))}
    </div>
  );
}

/** One quiet line for a widget with nothing to show. */
export function Empty({ text }: { text: string }) {
  return <div style={{ display: "flex", fontSize: T.small, fontWeight: 400, height: LINE_H, alignItems: "center" }}>{text}</div>;
}

/** What a box says when there is nothing to draw: what it is about, and why it is empty. */
export function Blank({ title, text }: { title: string; text: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, backgroundColor: Color.white }}>
      <Label text={title} />
      <Empty text={text} />
    </div>
  );
}

/** A single line that ends in an ellipsis instead of wrapping. Needs a flex row parent. */
export function Line({ text, size = T.body, weight = 400, color }: { text: string; size?: number; weight?: number; color?: string }) {
  return (
    <div
      style={{
        flexGrow: 1,
        width: 0,
        fontSize: size,
        fontWeight: weight,
        color: color ?? Color.black,
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
      }}
    >
      {text}
    </div>
  );
}

/** Whose it is: a disc in the person's colour. The only thing colour says on the board. */
export function Dot({ color, size = 14 }: { color: ColorName; size?: number }) {
  return <div style={{ width: size, height: size, flexShrink: 0, borderRadius: size / 2, backgroundColor: Color[color] }} />;
}

export function MiniWeather({ day, size = 40 }: { day: WeatherDay; size?: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", flexShrink: 0 }}>
      <img alt="" src={weatherIconUri(day.symbol)} width={size} height={size} />
      <div style={{ display: "flex", justifyContent: "flex-end", width: 62, fontSize: T.small, fontWeight: 600 }}>{temp(day.max)}</div>
      <div style={{ display: "flex", justifyContent: "flex-end", width: 62, fontSize: T.small, fontWeight: 400 }}>{temp(day.min)}</div>
    </div>
  );
}

export function temp(c: number): string {
  const r = Math.round(c);
  return `${r < 0 ? "−" : ""}${Math.abs(r)}°`; // a real minus sign, and never "-0°"
}

export function num(n: number, locale: string, digits = 1): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(n);
}

export function capitalize(s: string): string {
  return s.charAt(0).toLocaleUpperCase() + s.slice(1);
}

export function clock(date: Date, ctx: RenderContext): string {
  return new Intl.DateTimeFormat(ctx.config.locale, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: ctx.config.timezone,
  }).format(date);
}

export function svgUri(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
