import { type Board, boardKey } from "../src/device/spec";
import type { ContentInput, ContentView } from "../src/editor/content";
import type { EditorState, FrameView } from "../src/editor/http";
import type { Place } from "../src/editor/places";
import type { Layout } from "../src/layout/schema";
import type { PhotoEdit } from "./photo";

export type { ContentView, EditorState, FrameView, Place };

async function call(path: string, init?: RequestInit): Promise<Response> {
  let r: Response;
  try {
    r = await fetch(`/editor/api/${path}`, init);
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new Error("No contact with the backend. Check your connection and try again.");
  }
  if (r.ok) return r;
  const reason = await r.json().then(
    (j: { error?: string }) => j.error,
    () => undefined,
  );
  throw new Error(reason ?? `The backend answered ${r.status}`);
}

const json = (method: string, body: unknown, signal?: AbortSignal): RequestInit => ({
  method,
  body: JSON.stringify(body),
  headers: { "Content-Type": "application/json" },
  signal,
});
/** Every change is answered with how things are after it. */
const change = async (path: string, method: string, body: unknown): Promise<EditorState> => (await call(path, json(method, body))).json();

export const photoUrl = (id: string) => `/editor/api/photos/${id}`;

export const EXPORT = "/editor/api/export";

export const api = {
  state: async (): Promise<EditorState> => (await call("state")).json(),
  preview: async (frame: string | undefined, layout: Layout, photo: boolean, signal: AbortSignal): Promise<Blob> =>
    (await call("preview", json("POST", { frame, layout, photo }, signal))).blob(),
  /** Without an id it is a new one. */
  saveLayout: async (id: string | undefined, layout: Layout): Promise<{ state: EditorState; id: string }> =>
    (await call("layout", json("PUT", { id, layout }))).json(),
  removeLayout: (id: string) => change("layout", "DELETE", { id }),
  saveContent: (changes: { content: ContentInput; before: Partial<ContentView> }) => change("content", "PUT", changes),
  /** `lost`: how many backgrounds the file named that are not here. */
  restore: async (file: unknown): Promise<{ state: EditorState; lost: number }> => (await call("import", json("POST", file))).json(),
  addFrame: (name: string, model: FrameView["model"]) => change("frames", "POST", { name, model }),
  /** `before`: the layouts it was to show when this was opened. */
  saveFrame: (name: string, changes: Pick<FrameView, "options" | "shows"> & { before: Pick<FrameView, "shows"> }) =>
    change("frames", "PUT", { name, ...changes }),
  removeFrame: (name: string) => change("frames", "DELETE", { name }),
  findPlaces: async (name: string): Promise<Place[]> => (await call("places", json("POST", { name }))).json(),
  photo: async (id: string): Promise<Blob> => (await call(`photos/${id}`)).blob(),
  addPhoto: async (source: Blob): Promise<string> =>
    ((await (await call("photos", { method: "POST", body: source })).json()) as { id: string }).id,
  removePhoto: (id: string) => change(`photos/${id}`, "DELETE", undefined),
  background: async (id: string): Promise<{ photo: string; edit: PhotoEdit }> => (await call(`backgrounds/${id}`)).json(),
  addBackground: async (pixels: Uint8Array<ArrayBuffer>, photo: string, edit: PhotoEdit, board: Board): Promise<string> => {
    const form = new FormData();
    form.set("pixels", new Blob([pixels]));
    form.set("photo", photo);
    form.set("edit", JSON.stringify(edit));
    form.set("board", boardKey(board));
    return ((await (await call("backgrounds", { method: "POST", body: form })).json()) as { id: string }).id;
  },
};
