import { align, Color, capitalize, clock, defineWidget, svgUri, T } from "../kit";
import { sunTimes } from "../kit/sun";

function sunIcon(rising: boolean): string {
  const arrow = rising ? "M22,3 L31,14 H25 V20 H19 V14 H13 Z" : "M22,20 L31,9 H25 V3 H19 V9 H13 Z";
  return svgUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 44 44" shape-rendering="crispEdges"><path d="${arrow}" fill="${Color.black}"/><path d="M6,38 A16,16 0 0 1 38,38 Z" fill="${Color.black}"/><path d="M10,38 A12,12 0 0 1 34,38 Z" fill="${Color.yellow}"/><rect x="0" y="38" width="44" height="4" fill="${Color.black}"/></svg>`,
  );
}

/** Sunrise, sunset and how much daylight there is. */
export const sun = defineWidget({
  type: "sun",
  name: "Sunrise and sunset",
  group: "Day and weather",
  description: "Sunrise, sunset and hours of daylight, with the change since yesterday.",
  options: { align: align(["left", "right", "center"], "right") },
  requires: (config) => (config.location ? undefined : "set LATITUDE and LONGITUDE"),
  row: { height: 120 },
  words: {
    en: {
      daylight: (h: number, m: number) => `${h} h ${m} min of daylight`,
      /** Change since yesterday; never 0. */
      change: (m: number) => (m > 0 ? `${m} min more than yesterday` : `${-m} min less than yesterday`),
    },
    sv: {
      daylight: (h, m) => `${h} h ${m} min dagsljus`,
      change: (m) => (m > 0 ? `${m} min längre än igår` : `${-m} min kortare än igår`),
    },
    nb: {
      daylight: (h, m) => `${h} t ${m} min dagslys`,
      change: (m) => (m > 0 ? `${m} min lengre enn i går` : `${-m} min kortere enn i går`),
    },
    de: {
      daylight: (h, m) => `${h} Std. ${m} Min. Tageslicht`,
      change: (m) => (m > 0 ? `${m} Min. länger als gestern` : `${-m} Min. kürzer als gestern`),
    },
  },
  render({ options, ctx, t }) {
    const align = options.align === "right" ? "flex-end" : options.align === "center" ? "center" : "flex-start";
    const { day, changeMinutes } = sunTimes(ctx)!; // `requires` has seen to it
    const length = t.daylight(Math.floor(day.daylightMinutes / 60), day.daylightMinutes % 60);
    const time = (d: Date | undefined, rising: boolean) =>
      d ? (
        <div style={{ display: "flex", alignItems: "center", marginLeft: rising ? 0 : 30 }}>
          <img alt="" src={sunIcon(rising)} width={44} height={44} />
          <div style={{ fontSize: 44, fontWeight: 500, marginLeft: 12, lineHeight: 1 }}>{clock(d, ctx)}</div>
        </div>
      ) : null;
    return (
      <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, alignItems: align }}>
        <div style={{ display: "flex", alignItems: "center", height: 64 }}>
          {time(day.sunrise, true)}
          {time(day.sunset, false)}
        </div>
        <div style={{ fontSize: T.small, fontWeight: 400, marginTop: 6, whiteSpace: "nowrap" }}>
          {changeMinutes !== 0 ? `${capitalize(length)}, ${t.change(changeMinutes)}` : capitalize(length)}
        </div>
      </div>
    );
  },
});
