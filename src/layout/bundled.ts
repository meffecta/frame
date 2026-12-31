import smallLandscape from "../../layouts/standard/7-landscape.json";
import small from "../../layouts/standard/7-portrait.json";
import landscape from "../../layouts/standard/landscape.json";
import portrait from "../../layouts/standard/portrait.json";

/** The standard layouts, shipped with the Worker, by the board each is made for (boardKey), which is also what its file is called. As they are in the files. */
export const BUNDLED: Readonly<Record<string, unknown>> = {
  portrait,
  landscape,
  "7-portrait": small,
  "7-landscape": smallLandscape,
};
