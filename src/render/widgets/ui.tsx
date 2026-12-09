import { Color, type ColorName } from "../../device/spec";
import type { Rect } from "../../layout/engine";
import type { AnyWidget, WidgetOptions, WidgetType } from "../../layout/schema";
import type { WeatherDay } from "../../sources/yr";
import type { RenderContext } from "../context";
import { weatherIconUri } from "../icons";

/** What every widget gets: its options from the layout file, its box, and the data. */
export interface WidgetProps<T extends WidgetType = WidgetType> {
  opts: WidgetOptions<T>;
  rect: Rect;
  ctx: RenderContext;
}
export type WidgetRenderer<T extends WidgetType> = (props: WidgetProps<T>) => unknown;
export type { AnyWidget };

/** Type scale. Sizes are for Jost; nothing below 22 px survives one-bit rendering well. */
export const T = {
  label: 21,
  small: 24,
  body: 29,
  time: 25,
};

export const HEAD_H = 44;
export const LINE_H = 44;

/** Section heading: small tracked capitals, as on a printed timetable. */
export function Label({ text, ctx, color, height = HEAD_H }: { text: string; ctx: RenderContext; color?: string; height?: number }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-start", height, flexShrink: 0 }}>
      <div style={{ fontSize: T.label, fontWeight: 600, letterSpacing: 3.6, color: color ?? Color.black, whiteSpace: "nowrap" }}>
        {text.toLocaleUpperCase(ctx.config.locale)}
      </div>
    </div>
  );
}

/** One quiet line for a widget with nothing to show. */
export function Empty({ text }: { text: string }) {
  return <div style={{ display: "flex", fontSize: T.small, fontWeight: 400, height: LINE_H, alignItems: "center" }}>{text}</div>;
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

/** A person's marker: a disc in their colour with their initial. */
export function Marker({ name, color, size = 40, ring }: { name: string; color: ColorName; size?: number; ring?: boolean }) {
  if (ring) {
    return (
      <div
        style={{
          width: size,
          height: size,
          flexShrink: 0,
          borderRadius: size / 2,
          border: `4px solid ${Color[color]}`,
          boxSizing: "border-box",
        }}
      />
    );
  }
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: size / 2,
        backgroundColor: Color[color],
        color: color === "yellow" ? Color.black : Color.white,
        fontSize: Math.round(size * 0.56),
        fontWeight: 600,
      }}
    >
      {name.charAt(0).toLocaleUpperCase()}
    </div>
  );
}

export function Dot({ color, size = 14 }: { color: ColorName; size?: number }) {
  return <div style={{ width: size, height: size, flexShrink: 0, borderRadius: size / 2, backgroundColor: Color[color] }} />;
}

export function MiniWeather({ day, size = 40 }: { day: WeatherDay; size?: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", flexShrink: 0 }}>
      <img alt="" src={weatherIconUri(day.symbol)} width={size} height={size} />
      <div style={{ fontSize: T.small, fontWeight: 500, marginLeft: 6, whiteSpace: "nowrap" }}>{`${temp(day.max)} / ${temp(day.min)}`}</div>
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
