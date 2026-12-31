import type { AnySource } from "../kit/source";
import type { Widget } from "../kit/widget";
import { birthdays } from "./birthdays";
import { countdown } from "./countdown";
import { date } from "./date";
import { dayline } from "./dayline";
import { electricity } from "./electricity";
import { forecast } from "./forecast";
import { hours } from "./hours";
import { list } from "./list";
import { meals } from "./meals";
import { notes } from "./notes";
import { people } from "./people";
import { qr } from "./qr";
import { quote } from "./quote";
import { space } from "./space";
import { sun } from "./sun";
import { text } from "./text";
import { upcoming } from "./upcoming";
import { weather } from "./weather";

/**
 * Every widget a layout can use, in the order they are listed everywhere. To
 * add one, write its file and put it here; see docs/extending.md. Its sources
 * come along by themselves.
 */
export const widgets: readonly Widget[] = [
  date,
  weather,
  dayline,
  hours,
  forecast,
  sun,
  people,
  upcoming,
  notes,
  list,
  meals,
  countdown,
  birthdays,
  electricity,
  qr,
  quote,
  text,
  space,
];

const byType = new Map(widgets.map((w) => [w.type, w]));

export function widgetFor(type: string): Widget {
  const w = byType.get(type);
  if (!w) throw new Error(`no widget called "${type}"`);
  return w;
}

/** The options a widget has when it is new. */
export const fresh = (w: Widget) => w.schema.parse(w.sample);

/** Every source that some widget asks for when it is new. */
export function allSources(): AnySource[] {
  const requests = widgets.flatMap((w) => [w.needs(fresh(w)), w.uses(fresh(w))]).flatMap((r) => Object.values(r));
  return [...new Set(requests.map((r) => r.source))];
}
