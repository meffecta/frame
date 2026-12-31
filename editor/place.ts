/**
 * Where in the editor you are. It is kept in the address, so that the browser's
 * Back works and one place can link to another.
 */
export type Place =
  | { part: "frames"; frame?: string }
  | { part: "frames"; add: true }
  | { part: "layouts"; layout?: string }
  /** A new one, for this board (boardKey). */
  | { part: "layouts"; board: string }
  | { part: "content"; section?: string };

export function hashOf(p: Place): string {
  const [what, more] =
    p.part === "content"
      ? [p.section, undefined]
      : p.part === "frames"
        ? "add" in p
          ? ["", "new"]
          : [p.frame, undefined]
        : "board" in p
          ? ["", `new/${p.board}`]
          : [p.layout, undefined];
  // A frame can be called "new", so that word comes after an empty name.
  return `#${p.part}${what ? `/${encodeURIComponent(what)}` : ""}${more ? `//${more}` : ""}`;
}

export function placeOf(hash: string): Place {
  const [part, name = "", ...more] = hash.replace(/^#/, "").split("/");
  let what: string | undefined;
  try {
    what = decodeURIComponent(name) || undefined;
  } catch {
    what = undefined;
  }
  if (part === "content") return { part, section: what };
  if (part === "layouts") return more[0] === "new" && more[1] ? { part, board: more[1] } : { part, layout: what };
  return more[0] === "new" ? { part: "frames", add: true } : { part: "frames", frame: part === "frames" ? what : undefined };
}

export const go = (p: Place): void => {
  location.hash = hashOf(p);
};
