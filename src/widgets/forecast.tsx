import { Color, capitalize, defineWidget, Empty, Label, temp, z } from "../kit";
import { weatherIconUri } from "../render/icons";
import { almanac } from "../sources/almanac";
import { weather } from "../sources/weather";

/** The coming days, one column each. */
export const forecast = defineWidget({
  type: "forecast",
  name: "Coming days",
  group: "Day and weather",
  description: "The coming days: weekday, icon, high and low.",
  options: {
    days: z.number().int().min(2).max(7).default(4).describe("How many days, starting tomorrow."),
  },
  needs: () => ({ weather: weather() }),
  uses: () => ({ almanac: almanac() }),
  row: { height: 200 },
  render({ options, data, ctx, t }) {
    const { config } = ctx;
    const days = data.weather.days.filter((d) => d.date > ctx.today).slice(0, options.days);
    if (days.length === 0) return <Empty text={t.nothing} />;
    const fmt = new Intl.DateTimeFormat(config.locale, { weekday: "short", timeZone: "UTC" });
    const name = (date: string) => capitalize(fmt.format(new Date(`${date}T12:00:00Z`)).replace(/\.$/, ""));
    const red = (date: string) => (data.almanac?.days[date]?.red ? Color.red : undefined);
    return (
      <div style={{ display: "flex", flexGrow: 1, alignItems: "center" }}>
        {days.map((d) => (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flexGrow: 1, flexBasis: 0 }}>
            <Label text={name(d.date)} color={red(d.date)} height={34} />
            <img alt="" src={weatherIconUri(d.symbol)} width={84} height={84} />
            <div style={{ display: "flex", alignItems: "baseline", marginTop: 4 }}>
              <div style={{ fontSize: 36, fontWeight: 500 }}>{temp(d.max)}</div>
              <div style={{ fontSize: 26, fontWeight: 400, marginLeft: 10 }}>{temp(d.min)}</div>
            </div>
          </div>
        ))}
      </div>
    );
  },
});
