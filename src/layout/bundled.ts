import portrait from "../../layout.json";
import small from "../../layout-7.json";
import smallLandscape from "../../layout-7-landscape.json";
import landscape from "../../layout-landscape.json";

/** The standard layouts, shipped with the Worker at the repo root, by the board each is made for (boardKey). As they are in the files. */
export const BUNDLED: Readonly<Record<string, unknown>> = {
  portrait,
  landscape,
  "7-portrait": small,
  "7-landscape": smallLandscape,
};
