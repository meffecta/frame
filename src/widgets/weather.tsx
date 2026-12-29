import { align, capitalize, defineWidget, FACTS_H, Facts, Label, temp, tight } from "../kit";
import { DEGREE_ROOM } from "../render/fonts";
import { condition } from "../render/i18n";
import { weatherIconUri } from "../render/icons";
import { precipSummary } from "../render/precip";
import { weather as forecast } from "../sources/weather";

/** Current weather in type only. In a low box: the temperature, and one line under it. */
export const weather = defineWidget({
  type: "weather",
  name: "Weather now",
  group: "Day and weather",
  description:
    "Current weather in type. In a box under 320 pixels high: the temperature large and the rain summary under it, to stand next to the date. In a higher one also an icon, today's high and low, and wind.",
  options: {
    align: align(["left", "center", "right"], "center", "the block sits"),
  },
  needs: () => ({ weather: forecast() }),
  row: { height: 256 },
  render({ options, data: { weather }, rect, ctx, t }) {
    const { config } = ctx;
    const align = options.align === "center" ? "center" : options.align === "right" ? "flex-end" : "flex-start";
    const today = weather.days.find((d) => d.date === ctx.today);
    const rain = precipSummary(weather.hours, config.timezone, config.locale, t);
    const said = condition(weather.now.symbol, t);
    const range = today ? [`${temp(today.max)} / ${temp(today.min)}`] : [];
    // The rain is named only when it is something else than what is falling now.
    const named = rain.kind && !said.toLocaleLowerCase().includes(rain.kind.toLocaleLowerCase()) ? `${rain.kind} ` : "";
    const falling = rain.wet ? [`${named}${rain.when}`, `${rain.amount}`] : [];

    if (rect.h < 320) {
      const room = rect.h - FACTS_H;
      const text = temp(weather.now.temp);
      const size = Math.min(room * 1.12, rect.w / (text.length * 0.56));
      const edge = options.align === "right" ? -size * DEGREE_ROOM[ctx.font] : 0;
      return (
        <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, alignItems: align }}>
          <div style={{ display: "flex", height: room, alignItems: "flex-end" }}>
            <div style={{ fontSize: size, fontWeight: 500, lineHeight: 0.9, letterSpacing: tight(size, 0.045, ctx), marginRight: edge }}>
              {text}
            </div>
          </div>
          <Facts facts={[said, ...(rain.wet ? falling : range)]} width={rect.w} />
        </div>
      );
    }
    return (
      <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, alignItems: align, justifyContent: "center" }}>
        {config.location?.name ? <Label text={config.location.name} height={40} /> : null}
        <div style={{ display: "flex", alignItems: "center", height: 200 }}>
          <img alt="" src={weatherIconUri(weather.now.symbol)} width={150} height={150} />
          <div style={{ fontSize: 200, fontWeight: 500, lineHeight: 1, letterSpacing: tight(200, 0.045, ctx), marginLeft: 24 }}>
            {temp(weather.now.temp)}
          </div>
        </div>
        <Facts facts={[said, ...range, `${Math.round(weather.now.windSpeed)} m/s`]} width={rect.w} />
        <Facts facts={rain.wet ? falling.map(capitalize) : [rain.text]} width={rect.w} quiet />
      </div>
    );
  },
});
