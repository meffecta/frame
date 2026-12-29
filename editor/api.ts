import type { Orientation } from "../src/device/spec";
import type { EditorState } from "../src/editor/http";
import type { Layout } from "../src/layout/schema";
import type { PhotoEdit } from "./photo";

export type { EditorState };

async function call(path: string, init?: RequestInit): Promise<Response> {
  let r: Response;
  try {
    r = await fetch(`/editor/api/${path}`, init);
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new Error("No contact with the frame's backend. Check your connection and try again.");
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

export const api = {
  state: async (): Promise<EditorState> => (await call("state")).json(),
  preview: async (layout: Layout, photo: boolean, signal: AbortSignal): Promise<Blob> =>
    (await call("preview", json("POST", { layout, photo }, signal))).blob(),
  save: async (layout: Layout): Promise<EditorState> => (await call("layout", json("PUT", { layout }))).json(),
  background: async (id: string): Promise<{ edit: PhotoEdit; source: Blob }> => {
    const [edit, source] = await Promise.all([call(`backgrounds/${id}`), call(`backgrounds/${id}/photo.jpg`)]);
    return { ...((await edit.json()) as { edit: PhotoEdit }), source: await source.blob() };
  },
  addBackground: async (pixels: Uint8Array<ArrayBuffer>, source: Blob, edit: PhotoEdit, orientation: Orientation): Promise<string> => {
    const form = new FormData();
    form.set("pixels", new Blob([pixels]));
    form.set("source", source);
    form.set("edit", JSON.stringify(edit));
    form.set("orientation", orientation);
    return ((await (await call("backgrounds", { method: "POST", body: form })).json()) as { id: string }).id;
  },
};
