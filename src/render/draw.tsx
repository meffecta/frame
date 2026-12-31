import type { Config } from "../config";
import type { SourceRequest } from "../kit/source";
import { Blank } from "../kit/ui";
import { say, wordsFor } from "../kit/words";
import type { Placed } from "../layout/engine";
import type { AnyWidget, Layout } from "../layout/schema";
import type { Answers } from "../sources/collect";
import { widgetFor } from "../widgets/index";
import type { RenderContext } from "./context";
import { sharedText } from "./i18n";

/** Where widgets meet their data. */

/** What the widgets of a layout want to know. A widget that cannot say asks for nothing: it fails when it is drawn. */
export function requestsOf(layout: Layout, config: Config): SourceRequest[] {
  return layout.rows
    .flatMap((r) => r.widgets)
    .flatMap((w) => {
      const widget = widgetFor(w.type);
      if (widget.requires(config)) return [];
      try {
        return [...Object.values(widget.needs(w)), ...Object.values(widget.uses(w))];
      } catch {
        return [];
      }
    });
}

/** One widget in its box, or the reason there is nothing in it. */
export function drawWidget({ widget: options, rect }: Placed, ctx: RenderContext, answers: Answers): unknown {
  const widget = widgetFor(options.type);
  const { locale } = ctx.config;
  const missing = widget.requires(ctx.config);
  if (missing) return <Blank title={sharedText(widget.name, ctx.t)} text={capital(sharedText(missing, ctx.t))} />;

  const data: Record<string, unknown> = {};
  for (const [name, request] of Object.entries(widget.needs(options))) {
    const answer = answers.get(request.key);
    if (answer?.data === undefined) {
      const { status } = answer ?? {};
      const text = status?.state === "off" ? capital(sharedText(status.reason, ctx.t)) : ctx.t.nothing;
      return <Blank title={say(request.source.name, locale)} text={text} />;
    }
    data[name] = answer.data;
  }
  for (const [name, request] of Object.entries(widget.uses(options))) data[name] = answers.get(request.key)?.data;
  return widget.render({ options, data, rect, ctx, t: { ...ctx.t, ...wordsFor<object>(widget.words, locale) } });
}

/** Why a new widget of this type would have nothing to show yet, for the editor. */
export function whatIsMissing(options: AnyWidget, config: Config, off: (r: SourceRequest) => string | undefined): string | undefined {
  const widget = widgetFor(options.type);
  return widget.requires(config) ?? Object.values(widget.needs(options)).flatMap((r) => off(r) ?? [])[0];
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
