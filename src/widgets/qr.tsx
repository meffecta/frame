import { align, Color, defineWidget, Empty, FROM, svgUri, T, z } from "../kit";
import { joinText, qrCode } from "../qr";

/** Smaller modules than this are hard for a phone to tell apart. */
const MIN = 4;
const GAP = 24;
/** A narrower column beside the code has no room for a name. */
const COLUMN = 160;
const LINE = 38;
/** A label that is too wide goes on in a second line. */
const LINES = 2;
/** About how wide a letter is, in font sizes. */
const LETTER = 0.56;

/** "https://www.example.com/" is said as "example.com". */
const spoken = (address: string) => address.replace(/^(https?:\/\/(www\.)?|mailto:|tel:)/i, "").replace(/\/$/, "");
/** With what a phone needs to know it as an address. */
const whole = (address: string) =>
  (/^([a-z][a-z0-9+.-]*:\/\/|mailto:|tel:)/i.test(address) ? address : `https://${address}`).replace(/\s/g, "%20");

/** A code to point a phone at: joins a WiFi network from Content, or opens an address. */
export const qr = defineWidget({
  type: "qr",
  name: "QR code",
  group: "Home",
  description: "A code to point a phone at. It joins your WiFi, from Content, or opens an address.",
  options: {
    address: z
      .string()
      // Three bytes to a letter at most, which is as much as a code holds.
      .max(200)
      .optional()
      .describe("What it opens, such as example.com. Without one it joins the WiFi network.")
      .meta({ title: "Address" }),
    network: z
      .string()
      .regex(/^[a-z0-9]{1,32}$/)
      .optional()
      .describe("Which one, when there is no address. Without it: the first.")
      .meta({ title: "WiFi network", [FROM]: "networks" }),
    label: z
      .string()
      .max(60)
      .optional()
      .describe("What it says with the code. Without one: the network's name, or the address.")
      .meta({ title: "Label" }),
    labelPlace: z
      .enum(["beside", "under", "none"])
      .default("beside")
      .describe("Where the label is. In a narrow box it goes under the code.")
      .meta({ title: "Place of the label" }),
    align: align(["left", "center", "right"], "left", "the code sits"),
  },
  surface: "sheet",
  row: { height: 240 },
  words: {
    en: { wifi: "WiFi", none: "Add a WiFi network under Content, or an address", small: "The box is too small for the code" },
    sv: { wifi: "Wifi", none: "Lägg till ett wifi-nät under Innehåll, eller en adress", small: "Rutan är för liten för koden" },
    nb: { wifi: "Wifi", none: "Legg til et wifi-nett under Innhold, eller en adresse", small: "Ruten er for liten for koden" },
    de: { wifi: "WLAN", none: "Füge unter Inhalte ein WLAN hinzu oder eine Adresse", small: "Das Feld ist zu klein für den Code" },
  },
  render({ options, rect: { w, h }, ctx, t }) {
    const address = options.address?.trim();
    const { networks } = ctx.config;
    const network = options.network ? networks.find((n) => n.id === options.network) : networks[0];
    if (!address && !network) return <Empty text={t.none} />;
    const code = qrCode(address ? whole(address) : joinText(network!));
    const heading = address || options.label ? undefined : t.wifi;
    const label = options.label ?? (address ? spoken(address) : network!.name);

    // Under the code too when there is no room beside it, and away when there is none under it.
    const lines = label.length * T.body * LETTER > w ? LINES : 1;
    const labelH = LINE * (heading ? lines + 1 : lines) + GAP / 2;
    const module = (side: number) => Math.floor(side / code.size);
    const wanted = options.labelPlace;
    const beside = wanted === "beside" && w - h - GAP >= COLUMN;
    const under = wanted !== "none" && !beside && module(Math.min(w, h - labelH)) >= MIN;
    const m = module(Math.min(w, under ? h - labelH : h));
    if (m < MIN) return <Empty text={t.small} />;

    const side = code.size * m;
    const place = { left: "flex-start", center: "center", right: "flex-end" }[options.align];
    const maxWidth = beside ? w - side - GAP : w;
    const line = { maxWidth, height: LINE, overflow: "hidden", whiteSpace: "pre", textOverflow: "ellipsis" };
    return (
      <div
        style={{
          display: "flex",
          flexDirection: beside ? "row" : "column",
          width: w,
          height: h,
          ...(beside ? { alignItems: "center", justifyContent: place } : { alignItems: place, justifyContent: "center" }),
        }}
      >
        <img alt="" src={svgUri(drawn(code, m))} width={side} height={side} />
        {beside || under ? (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              ...(beside ? { marginLeft: GAP } : { marginTop: GAP / 2, alignItems: place }),
            }}
          >
            {heading ? <div style={{ ...line, fontSize: T.small, fontWeight: 600 }}>{heading}</div> : null}
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                maxWidth,
                maxHeight: LINE * LINES,
                overflow: "hidden",
                justifyContent: beside ? "flex-start" : place,
              }}
            >
              {pieces(label).map((piece) => (
                <div style={{ ...line, fontSize: T.body, fontWeight: 400 }}>{piece}</div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    );
  },
});

/** Where a label can go on in the next line: after a space, a dot or a slash. */
const pieces = (label: string) => label.match(/[^\s./]*[\s./]*/g)!.filter(Boolean);

/** Runs of black on whole pixels. */
function drawn({ size, dark }: ReturnType<typeof qrCode>, m: number): string {
  let path = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!dark[y * size + x]) continue;
      const from = x;
      while (x < size && dark[y * size + x]) x++;
      path += `M${from * m} ${y * m}h${(x - from) * m}v${m}h${(from - x) * m}z`;
    }
  }
  const side = size * m;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}" viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges"><path d="${path}" fill="${Color.black}"/></svg>`;
}
