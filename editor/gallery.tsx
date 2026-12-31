import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { type Board, boardKey } from "../src/device/spec";
import type { Layout } from "../src/layout/schema";
import { api, type EditorState } from "./api";
import { Field, Plus, TextInput } from "./fields";
import { Plan } from "./panels";
import { hashOf } from "./place";
import { boardName, boardsOf, layoutName, usesOf } from "./shows";
import { type Said, Top } from "./top";
import type { Shelf } from "./widgets";
import { t } from "./words";

interface Props {
  state: EditorState;
  shelf: Shelf;
  nav: ComponentChildren;
}

/** All the layouts, for each kind of frame and way to stand. */
export function Gallery({ state, shelf, nav, unsaved }: Props & { unsaved(id: string): boolean }) {
  const shownWhere = (id: string) => {
    const uses = usesOf(state.frames, id);
    return uses.length > 0 ? uses.map((u) => u.frame.label).join(", ") : t("Not shown");
  };
  return (
    <div class="app page alone">
      <Top nav={nav} said={{ text: t("Any frame of the right kind can show them.") }} />
      <main class="sheet gallery">
        {boardsOf(state).map((board) => (
          <section key={boardKey(board)}>
            <h2>{boardName(board)}</h2>
            <ul>
              {state.layouts
                .filter((l) => boardKey(l.layout) === boardKey(board))
                .map((l) => (
                  <li key={l.id}>
                    <a href={hashOf({ part: "layouts", layout: l.id })}>
                      <Plan layout={l.layout} shelf={shelf} />
                      <b>{layoutName(l)}</b>
                      <small>
                        {shownWhere(l.id)}
                        {unsaved(l.id) ? `. ${t("Not saved")}` : ""}
                      </small>
                    </a>
                  </li>
                ))}
              <li>
                <a class="new" href={hashOf({ part: "layouts", board: boardKey(board) })}>
                  <svg viewBox={board.orientation === "portrait" ? "0 0 3 4" : "0 0 4 3"} aria-hidden="true" />
                  <b>
                    <Plus />
                    {t("New layout")}
                  </b>
                </a>
              </li>
            </ul>
          </section>
        ))}
      </main>
    </div>
  );
}

/** A new one, which starts as a copy of something there is. */
export function NewLayout({ state, shelf, nav, board, onAdded }: Props & { board: Board; onAdded(state: EditorState, id: string): void }) {
  const fits = (l: Layout) => boardKey(l) === boardKey(board);
  const starts = [
    ...state.layouts.filter((l) => fits(l.layout)).map((l) => l.layout),
    // The first is the standard one as it came, which is among the layouts already.
    ...state.presets.filter(fits).slice(1),
  ];
  const [name, setName] = useState("");
  const [start, setStart] = useState(0);
  const [said, setSaid] = useState<Said>();
  const [busy, setBusy] = useState(false);
  const add = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { state, id } = await api.saveLayout(undefined, { ...starts[start], name: name.trim() });
      onAdded(state, id);
    } catch (e) {
      setSaid({ text: t("Not added. {why}", { why: (e as Error).message }), bad: true });
      setBusy(false);
    }
  };
  return (
    <div class="app page alone">
      <Top nav={nav} said={said} />
      <main class="sheet">
        <form class="form" onSubmit={add}>
          <h2>{t("New layout")}</h2>
          <p class="hint">{t("For {board}.", { board: boardName(board) })}</p>
          <Field label={t("Name")} help={t("For example Morning or Weekend.")}>
            {(id) => <TextInput id={id} autocomplete="off" maxLength={40} value={name} onText={setName} />}
          </Field>
          <fieldset class="starts">
            <legend>{t("Start from")}</legend>
            {starts.map((l, i) => (
              <label key={i}>
                <input type="radio" name="start" checked={i === start} onChange={() => setStart(i)} />
                <Plan layout={l} shelf={shelf} />
                {l.name}
              </label>
            ))}
          </fieldset>
          <button type="submit" class="more" disabled={!name.trim() || busy}>
            <Plus />
            {t("Add the layout")}
          </button>
        </form>
      </main>
    </div>
  );
}
