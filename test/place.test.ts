import { describe, expect, it } from "vitest";
import { hashOf, type Place, placeOf } from "../editor/place";

describe("where you are in the editor", () => {
  it("is in the address", () => {
    const places: [string, Place][] = [
      ["#frames/k%C3%B6ket%2F2", { part: "frames", frame: "köket/2" }],
      ["#frames/new", { part: "frames", frame: "new" }],
      ["#frames//new", { part: "frames", add: true }],
      ["#layouts", { part: "layouts" }],
      ["#layouts/morning", { part: "layouts", layout: "morning" }],
      ["#layouts//new/7-landscape", { part: "layouts", board: "7-landscape" }],
      ["#content/people", { part: "content", section: "people" }],
    ];
    for (const [hash, place] of places) {
      expect(hashOf(place)).toBe(hash);
      expect(placeOf(hash)).toEqual(place);
    }
  });

  it("is the frames when it says nothing that is known", () => {
    for (const hash of ["", "#", "#attic/x", "#frames/%"]) expect(placeOf(hash)).toEqual({ part: "frames", frame: undefined });
  });
});
