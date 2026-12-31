import { existsSync, readFileSync } from "node:fs";
import { CODES, LANGUAGES, type LanguageCode } from "../languages/index";
import type { Text } from "../languages/sv/editor";
import type { SiteText } from "../languages/sv/site";
import { type Entries, speaker, type With } from "../languages/text";
import { widgets } from "../src/widgets/index";

/**
 * The website's page, the same in every language. The one in English is at the
 * top of site/, the others in a folder of their own with their own pictures.
 * `pnpm site` writes them.
 */
const HOME = "https://frame.meffecta.com/";
const GITHUB = "https://github.com/meffecta/frame";
const EMAIL = "marcus@meffecta.com";
/** The makers of the display have their pages in some languages. The others get the English ones. */
const SHOP: Partial<Record<LanguageCode, { home: string; large: string; small: string }>> = {
  de: {
    home: "https://paperlesspaper.de/",
    large: "https://paperlesspaper.de/openpaper-l",
    small: "https://paperlesspaper.de/buy-7-inch-epaper-picture-frame",
  },
};
const SHOP_ENGLISH = {
  home: "https://paperlesspaper.de/en",
  large: "https://paperlesspaper.de/en/openpaper-l",
  small: "https://paperlesspaper.de/en/buy-7-inch-epaper-picture-frame",
};

/** Where a language's page and pictures are, in site/ and on the web. */
export const folderOf = (code: LanguageCode): string => (code === "en" ? "" : `${code}/`);

export type SiteSay = <S extends Text | SiteText>(text: S, ...[values]: With<S, string | number>) => string;
export interface Speaker {
  t: SiteSay;
  /** For a widget's name and description, which the types do not know. */
  tell(text: string): string;
}
/** Says things in the language of a page: the website's own words, and the editor's. */
export async function siteSpeaker(code: LanguageCode): Promise<Speaker> {
  const own: { site: Entries } = code === "en" ? { site: {} } : await import(`../languages/${code}/site.ts`);
  const say = speaker(LANGUAGES[code].locale, { ...(await LANGUAGES[code].editor()), ...own.site });
  return { t: (text, ...[values]) => say(values ? { text, values } : text), tell: say };
}

const esc = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
/** A text with tags in it, each made into what `tags` says. */
const rich = (text: string, tags: Record<string, (words: string) => string>) =>
  text
    .split(/(<\w+>.*?<\/\w+>)/)
    .map((part) => {
      const [, tag, words] = /^<(\w+)>(.*)<\/\w+>$/.exec(part) ?? [];
      return tag && Object.hasOwn(tags, tag) ? tags[tag](esc(words)) : esc(part);
    })
    .join("");
const link =
  (href: string, attributes = "") =>
  (words: string) =>
    `<a href="${href}"${attributes}>${words}</a>`;

/** Width and height, from the start of a PNG file. */
const sizeOfPng = (file: string) => {
  const png = readFileSync(file);
  return { w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
};

export async function sitePage(code: LanguageCode): Promise<string> {
  const { t, tell } = await siteSpeaker(code);
  const x = ((...args: Parameters<SiteSay>) => esc(t(...args))) as SiteSay;
  const root = code === "en" ? "" : "../";
  const own = `${HOME}${folderOf(code)}`;
  const shop = SHOP[code] ?? SHOP_ENGLISH;
  /** The guides are in English. */
  const guide = (path: string) => link(`${GITHUB}/blob/main/docs/${path}`, code === "en" ? "" : ' hreflang="en"');

  const WAKE = [
    ["06", t("Dark until 09:06. Alva needs her gym bag today.")],
    ["12", t("Light until 15:12. Sam has the dentist at 14:30.")],
    ["17", t("Dark already. Swimming at 18:00, book club at 19:30.")],
  ].map(([time, now]) => ({
    time,
    now: esc(now),
    alt: x(
      "The board at {time} on Thursday 10 December, with the next twelve hours of weather and a row each for Alva, Noah, Sam and Maja.",
      { time: `${time}:00` },
    ),
  }));
  const noon = WAKE[1];
  const LAYOUTS = (
    [
      ["family", "Family"],
      ["today", "Today"],
      ["kitchen", "Kitchen"],
      ["minimal", "Minimal"],
    ] as const
  ).map(([id, name]) => ({ id, name: x(name), alt: x("The board drawn with the layout {name}.", { name: t(name) }) }));
  const TIMES = [
    {
      board: "weekday",
      name: x("Weekday mornings"),
      alt: x("The board on a Friday morning: the next twelve hours of weather, and what everyone needs today and tomorrow."),
    },
    {
      board: "weekend",
      name: x("Weekends"),
      alt: x("The board on a Saturday: a countdown to Christmas Eve, the dinner plan and the shopping list."),
    },
    {
      board: "photo-dog",
      photo: "dog",
      name: x("The rest of the time"),
      alt: x("The board on a Thursday evening: a husky in the snow, with the date and the weather below."),
    },
  ];
  const PHOTOS = [
    {
      id: "lake",
      alt: x(
        "Snowy trees above a blue lake, with the date and the weather in the mist and a row for each person in a pale box on the water.",
      ),
    },
    {
      id: "beach",
      landscape: true,
      alt: x(
        "A family on a beach at sunset, on a frame lying down, with the date and the weather in the sky and the coming days on the sand beside them.",
      ),
    },
  ];
  const SHOWS = [
    {
      dot: "blue",
      name: x("Weather"),
      what: x("The next 12 hours in one band, blue while the sun is up and black while it is down, with temperature and rain."),
      from: x("MET Norway, the service behind yr.no"),
    },
    {
      dot: "red",
      name: x("People"),
      what: x("A row each, with today and tomorrow side by side. Reminders are in bold."),
      from: x("Your calendars, such as Google Calendar"),
    },
    {
      dot: "yellow",
      name: x("Reminders"),
      what: x(
        "Notes, whose turn it is to take the bins out, the shopping list, dinner for the week, and the days left until something nice.",
      ),
      from: x("You, in the editor, or your AI assistant"),
    },
    {
      dot: "green",
      name: x("Electricity"),
      what: x("Today’s price hour by hour, with the cheap hours in green. For Sweden."),
      from: "Elpriset just nu",
    },
  ];
  const ASKS = [
    {
      say: x("“We’re out of milk and eggs.”"),
      call: `add_list_items\n{ "items": ["${t("Milk")}", "${t("Eggs")}"] }`,
      crop: "list",
      alt: x("The shopping list on the board, with Milk and Eggs at the top."),
    },
    {
      say: x("“Remind Maja to call Grandma.”"),
      call: `add_note\n{ "text": "${t("Call Grandma")}",\n  "person": "Maja" }`,
      crop: "note",
      alt: x("Maja’s row on the board, with Call Grandma in bold."),
    },
    {
      say: x("“How long until Christmas Eve?”"),
      call: `set_countdown\n{ "title": "${t("Christmas Eve")}",\n  "date": "2026-12-24" }`,
      crop: "count",
      alt: x("The countdown on the board: 14 days until Christmas Eve."),
    },
  ];
  const NIGHT = [
    [
      x("Every 15 minutes"),
      x("Your copy of frame, on Cloudflare, checks the weather and the calendars. If something has changed, it draws a new picture."),
    ],
    [
      x("At the times you choose"),
      x("The display wakes, fetches the finished picture and goes back to sleep. If nothing is new, it leaves the screen alone."),
    ],
    [x("When you can’t wait"), x("Press the button on the display, and the latest picture is on the wall in about a minute and a half.")],
  ];
  const editor = sizeOfPng(`site/${folderOf(code)}editor.png`);
  // A widget that only leaves room has no picture.
  const shown = widgets.flatMap(({ type, name, description }) => {
    const src = `widgets/${type}.png`;
    const file = `site/${folderOf(code)}${src}`;
    return existsSync(file) ? [{ src, ...sizeOfPng(file), name: tell(name), description: tell(description) }] : [];
  });
  /** A board as it hangs at home, on its photo if it has one. */
  const framed = ({ board, photo, alt, landscape }: { board: string; photo?: string; alt: string; landscape?: boolean }) => {
    const img = (src: string, words: string) =>
      `<img src="${src}.png" ${landscape ? 'width="1600" height="1200"' : 'width="1200" height="1600"'} loading="lazy" alt="${words}" />`;
    return `<div class="frame"><div class="mat">${photo ? img(`${root}photos/${photo}`, "") : ""}${img(`boards/${board}`, alt)}</div></div>`;
  };
  const each = <T>(list: readonly T[], html: (item: T) => string) => list.map(html).join("\n");

  return `<!doctype html>
<!-- Written by \`pnpm site\` from scripts/site-page.ts and languages/. Do not edit by hand. -->
<html lang="${code}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${x("frame: a family board on e-paper")}</title>
    <meta
      name="description"
      content="${x("An open-source family board, developed to work with the OpenPaper e-paper displays from paperlesspaper: weather, everyone's calendar, dinner and reminders. Runs on Cloudflare's free plan.")}"
    />
    <meta name="theme-color" content="#d6d6d6" />
    <meta property="og:type" content="website" />
    <meta property="og:locale" content="${LANGUAGES[code].locale.replace("-", "_")}" />
    <meta property="og:title" content="${x("frame: a family board on e-paper")}" />
    <meta property="og:description" content="${x("Weather, everyone's calendar, dinner and reminders on the kitchen wall. Open source.")}" />
    <meta property="og:url" content="${own}" />
    <meta property="og:image" content="${own}og.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="canonical" href="${own}" />
${each(CODES, (c) => `    <link rel="alternate" hreflang="${c}" href="${HOME}${folderOf(c)}" />`)}
    <link rel="alternate" hreflang="x-default" href="${HOME}" />
    <link rel="icon" href="${root}favicon.svg" type="image/svg+xml" />
    <link rel="preload" href="${root}fonts/jost-latin-500-normal.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="stylesheet" href="${root}style.css" />
    <script src="${root}layouts.js" defer></script>
    <script src="${root}site.js" defer></script>
  </head>
  <body>
    <a class="skip" href="#main">${x("Skip to content")}</a>
    <header class="top wrap">
      <a class="name" href="./">frame</a>
      <nav aria-label="${x("Main#menu")}">
        <a href="#editor">${x("Editor")}</a>
        <a href="#layout">${x("Layout")}</a>
        <a href="#widgets">${x("Widgets")}</a>
        <a href="#assistants">${x("Assistants")}</a>
        <a href="#set-up">${x("Set up")}</a>
        <a href="${GITHUB}">GitHub</a>
      </nav>
      <details class="languages">
        <summary><span class="hidden">${x("Language")}: </span>${LANGUAGES[code].name}</summary>
        <ul>
${each(
  CODES,
  (c) =>
    `          <li><a href="${root}${folderOf(c) || (root ? "" : "./")}" lang="${c}" hreflang="${c}"${c === code ? ' aria-current="page"' : ""}>${LANGUAGES[c].name}</a></li>`,
)}
        </ul>
      </details>
    </header>

    <main id="main">
      <section class="hero" data-time="${noon.time}">
        <div class="wrap hero-grid">
          <h1>${x("Everyone’s day,\non the kitchen wall").replace("\n", " <br />")}</h1>

          <fieldset class="wake">
            <legend>${x("The frame wakes at")}</legend>
${each(
  WAKE,
  ({ time, now, alt }) =>
    `            <label><input type="radio" name="wake" value="${time}" data-now="${now}" data-alt="${alt}"${time === noon.time ? " checked" : ""} /><span>${time}:00</span></label>`,
)}
          </fieldset>

          <div class="intro">
            <p class="now" aria-live="polite">${noon.now}</p>
            <p class="lede">
              ${rich(
                t(
                  "frame is a board for the whole family: the weather, everyone’s calendar, and the things to remember. It is developed to work with the OpenPaper L and the smaller OpenPaper 7, the colour <keep>e-paper</keep> displays from <a>paperlesspaper</a>.",
                ),
                { keep: (words) => `<span class="keep">${words}</span>`, a: link(shop.home) },
              )}
            </p>
            <p>${x("It is open source and runs on Cloudflare’s free plan.")}</p>
            <p class="actions">
              <a class="button" href="#set-up">${x("Set up your own")}</a>
              <a href="${GITHUB}">${x("See the code on GitHub")}</a>
            </p>
          </div>

          <div class="board" id="hero-board">
            <img src="boards/today-${noon.time}.png" width="1200" height="1600" alt="${noon.alt}" />
          </div>
        </div>
      </section>

      <section class="wrap photos" aria-labelledby="photos-title">
        <h2 id="photos-title">${x("With your own photo behind it")}</h2>
        <p class="sub">${x("Choose a photo in the editor, crop it, and place the day around what matters in it. Hang the frame upright or lying down.")}</p>
        <ul class="hung">
${each(
  PHOTOS,
  ({ id, landscape, alt }) => `          <li${landscape ? ' class="landscape"' : ""}>
            ${framed({ board: `photo-${id}`, photo: id, alt, landscape })}
          </li>`,
)}
        </ul>
      </section>

      <section class="wrap shows" aria-labelledby="shows-title">
        <h2 id="shows-title">${x("Read it from across the room")}</h2>
        <p class="sub">${x("The date and the temperature are large. Everything else is quiet, and in the same place every day.")}</p>
        <table>
          <thead>
            <tr>
              <th scope="col"><span class="hidden">${x("Part of the board")}</span></th>
              <th scope="col">${x("What you see")}</th>
              <th scope="col">${x("Where it comes from")}</th>
            </tr>
          </thead>
          <tbody>
${each(
  SHOWS,
  ({ dot, name, what, from }) => `            <tr>
              <th scope="row"><i class="dot ${dot}"></i>${name}</th>
              <td>${what}</td>
              <td>${from}</td>
            </tr>`,
)}
          </tbody>
        </table>
        <p class="after">${rich(t("The board and the editor speak several languages. If yours is missing, <a>add it</a>."), { a: guide("languages.md") })}</p>
      </section>

      <section class="wrap editor" id="editor" aria-labelledby="editor-title">
        <h2 id="editor-title">${x("Another board for the weekend")}</h2>
        <p class="sub">
          ${x("Make several boards, and choose the days and hours each is shown. The frame wakes when it is time for the next one. Turn the frame upside down, and it can show something else again.")}
        </p>
        <ul class="times">
${each(
  TIMES,
  ({ name, ...board }) => `          <li>
            <h3>${name}</h3>
            ${framed(board)}
          </li>`,
)}
        </ul>
        <p class="sub browser">${x("You make them in your browser. Pull a widget onto the frame, and see it with today’s weather and calendars.")}</p>
        <img class="screen" src="editor.png" width="${editor.w}" height="${editor.h}" loading="lazy" alt="${x("The editor: widgets to add on the left, the frame in the middle, and settings for the chosen widget on the right.")}" />
      </section>

      <section class="wrap layout" id="layout" aria-labelledby="layout-title">
        <div class="layout-text">
          <h2 id="layout-title">${x("Underneath, it is one file")}</h2>
          <p class="sub">
            ${x("A board is a stack of rows, described in a small JSON file that you can also write yourself. Point at a row to see where it ends up, or start from one of the other examples.")}
          </p>
          <fieldset class="pick" hidden>
            <legend class="hidden">${x("Layout")}</legend>
${each(
  LAYOUTS,
  ({ id, name, alt }) =>
    `            <label><input type="radio" name="layout" value="${id}" data-alt="${alt}"${id === "family" ? " checked" : ""} /><span>${name}</span></label>`,
)}
          </fieldset>
          <div class="code" id="layout-code"></div>
          <p class="after">${guide("layout.md")(x("How the layout file works"))}</p>
        </div>
        <div class="board" id="layout-board">
          <img src="boards/family.png" width="1200" height="1600" loading="lazy" alt="${LAYOUTS[0].alt}" />
          <div class="mark" hidden></div>
        </div>
      </section>

      <section class="wrap widgets" id="widgets" aria-labelledby="widgets-title">
        <h2 id="widgets-title">${x("Pick the widgets you want")}</h2>
        <p class="sub">
          ${rich(t("These come with frame. If the one you want is missing, <a>make it</a> and share it with everyone else."), { a: guide("extending.md") })}
        </p>
        <ul>
${each(
  shown,
  ({ src, w, h, name, description }) => `          <li>
            <h3>${esc(name)}</h3>
            <p>${esc(description)}</p>
            <img src="${src}" width="${w}" height="${h}" loading="lazy" alt="${x("{name}, with example data.", { name })}" />
          </li>`,
)}
        </ul>
      </section>

      <section class="wrap assistants" id="assistants" aria-labelledby="assistants-title">
        <h2 id="assistants-title">${x("Your assistant can write on it")}</h2>
        <p class="sub">
          ${x("Give an AI assistant the address and a token, and it can keep the board up to date. It works over MCP or plain HTTP.")}
        </p>
        <ul class="asks">
${each(
  ASKS,
  ({ say, call, crop, alt }) => `          <li>
            <p class="say">${say}</p>
            <pre><code>${esc(call).replaceAll("&quot;", '"')}</code></pre>
            <div class="crop ${crop}" style="background-image: url(boards/kitchen.png)" role="img" aria-label="${alt}"></div>
          </li>`,
)}
        </ul>
        <p class="after">${guide("agents.md")(x("All the tools, and how to connect"))}</p>
      </section>

      <section class="night" aria-labelledby="night-title">
        <div class="wrap">
          <h2 id="night-title">${x("Asleep for most of the day")}</h2>
          <dl>
${each(
  NIGHT,
  ([when, what]) => `            <div>
              <dt>${when}</dt>
              <dd>${what}</dd>
            </div>`,
)}
          </dl>
        </div>
      </section>

      <section class="wrap setup" id="set-up" aria-labelledby="setup-title">
        <h2 id="setup-title">${x("Set up your own")}</h2>
        <ol>
          <li>
            <h3>${x("Get the display")}</h3>
            <p>
              ${rich(
                t(
                  "frame is made for the 13.3-inch <l>OpenPaper L</l> and the 7.3-inch <small>OpenPaper 7</small> from <a>paperlesspaper</a>. The OpenPaper 7 is new here and has not been tried on a real one yet. You also need a Cloudflare account, and the free plan is enough.",
                ),
                { l: link(shop.large), small: link(shop.small), a: link(shop.home) },
              )}
            </p>
            <p>${rich(t("paperlesspaper publishes its firmware and hardware files <a>on GitHub</a>."), { a: link("https://github.com/paperlesspaper") })}</p>
          </li>
          <li>
            <h3>${x("Deploy your copy")}</h3>
            <p>
              ${x("The button copies the code to your own GitHub or GitLab account, asks for two passwords, and starts it. Then you open the editor and fill in your place, calendars and people.")}
            </p>
            <p>
              <a class="button" href="https://deploy.workers.cloudflare.com/?url=${GITHUB}">${x("Deploy to Cloudflare")}</a>
            </p>
          </li>
          <li>
            <h3>${x("Change the firmware")}</h3>
            <p>
              ${rich(
                t(
                  "Out of the box, the display only takes pictures from paperlesspaper’s cloud. Their <a>offline firmware</a> lets it fetch from an address you choose. You install it from Chrome or Edge, and <code>its code is on GitHub</code>.",
                ),
                {
                  a: link("https://paperlesspaper.github.io/paperlesspaper-firmware-offline/"),
                  code: link("https://github.com/paperlesspaper/paperlesspaper-firmware-offline"),
                },
              )}
            </p>
            <p class="warn">
              <i class="dot red"></i><span>${rich(
                t(
                  "<b>Back up the certificate partition first.</b> Without that backup you can’t go back to the original firmware on your own. <a>Read this before you start</a>.",
                ),
                { b: (words) => `<strong>${words}</strong>`, a: guide("device.md") },
              )}</span>
            </p>
          </li>
          <li>
            <h3>${x("Give the display its address")}</h3>
            <p>
              ${x("On the firmware’s settings page, enter your WiFi, the address of your copy, a name for the display and the password. The first picture appears within a minute.")}
            </p>
          </li>
        </ol>
        <p class="after">
          ${guide("deploy.md")(x("The full guide, with every setting and what to do when something fails"))}
        </p>
      </section>
    </main>

    <footer class="wrap">
      <p>${rich(t("frame is open source under the MIT license, from <a>Meffecta</a>."), { a: link("https://meffecta.com") })}</p>
      <p>${rich(t("It is developed to work with the OpenPaper L and the OpenPaper 7 from <a>paperlesspaper</a>."), { a: link(shop.home) })}</p>
      <p>${x("Questions or ideas? Write to {email}.", { email: EMAIL }).replace(EMAIL, link(`mailto:${EMAIL}`)(EMAIL))}</p>
      <p>${x("The people and plans on the example boards are made up.")}</p>
    </footer>
  </body>
</html>
`;
}
