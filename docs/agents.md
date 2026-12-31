# Letting agents update the frames

Calendar events already reach the frame: anything an assistant adds to a calendar you show turns up on the board. For everything else there is an API. With it an agent can:

- leave a **note**, for everyone or in one person's row ("Ring farmor", until Friday)
- keep a **list**, such as the shopping list
- set the **dinner plan** (or the school lunch) per day
- start a **countdown** to a date
- read, change and add **layouts**, and choose which one a frame shows **when**
- ask for a **redraw**

The same tools are available as plain HTTP and as an MCP server. Use whichever your agent speaks.

## Turn it on

Add a token to `.dev.vars` and upload it:

```sh
echo "API_TOKEN=$(openssl rand -hex 24)" >> .dev.vars
pnpm cf secret bulk .dev.vars
```

Without `API_TOKEN` (at least 16 characters) the API answers 503. The token is separate from the frames' own `FRAME_PASSWORD` on purpose: the frame can only read, and an agent's token cannot be guessed from the frame's settings.

## Plain HTTP

Every tool is `POST /api/tools/<name>` with a JSON body and `Authorization: Bearer <API_TOKEN>`.

```sh
URL=https://frame.<you>.workers.dev
AUTH="Authorization: Bearer $API_TOKEN"

curl -X POST -H "$AUTH" $URL/api/tools/get_board
curl -X POST -H "$AUTH" -d '{"text":"Ring farmor","person":"Maja","until":"2026-12-11"}' $URL/api/tools/add_note
curl -X POST -H "$AUTH" -d '{"items":["Mjölk","Saffran"]}' $URL/api/tools/add_list_items
curl -X POST -H "$AUTH" -d '{"meals":[{"date":"2026-12-10","text":"Fiskgratäng"}]}' $URL/api/tools/set_meals
curl -X POST -H "$AUTH" -d '{"title":"Julafton","date":"2026-12-24"}' $URL/api/tools/set_countdown
```

A successful call answers `{"ok": true, …}`. Otherwise `{"ok": false, "error": "…"}` with status 400 (the input is wrong), 422 (the input is fine but cannot be applied, for example an unknown person), 401 or 404. The error text says what to change.

- `GET /api` lists every tool with its input schema.
- `GET /api/openapi.json` is the same as an OpenAPI 3.1 document, for agents that take one.

## MCP

`POST /mcp` is an MCP server over HTTP with the same tools and the same bearer token. It answers each request with plain JSON: no session, no stream.

A client that takes a config file:

```json
{
  "mcpServers": {
    "frame": {
      "type": "http",
      "url": "https://frame.<you>.workers.dev/mcp",
      "headers": { "Authorization": "Bearer <API_TOKEN>" }
    }
  }
}
```

Grok's API takes remote MCP servers as a tool. Going by [xAI's documentation](https://docs.x.ai/docs/guides/tools/remote-mcp-tools), the entry in `tools` looks like this (not tried against Grok here):

```json
{
  "type": "mcp",
  "server_url": "https://frame.<you>.workers.dev/mcp",
  "server_label": "frame",
  "server_description": "Our e-paper frames: notes, lists, dinner plan, countdowns.",
  "headers": { "Authorization": "Bearer <API_TOKEN>" }
}
```

xAI also has an `authorization` field, but its documentation doesn't say whether it adds the word `Bearer` itself, so the explicit header is the safer choice. Their native SDK calls the field `extra_headers`.

**What has been tested.**

- The official MCP TypeScript client library (`@modelcontextprotocol/sdk` 1.32, protocol 2025-11-25) connects, lists the tools and calls them. This runs in the test suite, against the handler in-process (`test/mcp-client.test.ts`).
- Hand-written JSON-RPC requests against a local Worker, with the Durable Object: the same calls, plus the bearer check.
- The stateless 2026-07-28 revision (`server/discover`, the header checks) is implemented from the specification and covered by unit tests only. No client that speaks it has been tried.
- Grok has not been tried.

To check a deployed frame with the official inspector:

```sh
npx @modelcontextprotocol/inspector --cli https://frame.<you>.workers.dev/mcp \
  --transport http --header "Authorization: Bearer $API_TOKEN" --method tools/list
```

## The tools

| tool | input | |
|---|---|---|
| `get_board` | | Today's date, the people, the frames in use, and everything agents have put on the board. Call it first. |
| `add_note` | `text`, `person?`, `until?`, `repeat?`, `turns?` | A reminder. With `person` it is shown in bold in that person's row; without, it goes under "Kom ihåg". `until` (YYYY-MM-DD) is the last day it shows. `repeat` is for what comes back: `{"from": "2026-12-10", "every": 2, "unit": "week"}` is every other Thursday, and `"days": [1, 3]` with `week` is Mondays and Wednesdays. It is shown on the day, and the day before under tomorrow. `turns` is a list of people who take turns, instead of `person`. |
| `remove_note` | `id` | |
| `clear_notes` | `person?` | All notes, or one person's. |
| `set_list` | `list?`, `title?`, `items` | Replace a list. `list` defaults to `shopping`. |
| `add_list_items` | `list?`, `items` | Items already on the list are not repeated. |
| `remove_list_items` | `list?`, `items` | Case does not matter. |
| `set_meals` | `meals: [{date, text}]` | Other dates are kept. An empty `text` clears a date. |
| `set_countdown` | `title`, `date` | The same title again moves the date. |
| `remove_countdown` | `id` | |
| `get_layout` | `layout?`, `frame?` | A layout, by its name or id from `get_board`, and the JSON Schema for writing one. Without `layout`: the one the frame shows now. |
| `set_layout` | `layout`, `name?` | Change a layout, or add one if there is none by that name. Every frame that shows it changes. In the layout, `frame` is the model it is made for, and `orientation` whether it is upright (`portrait`) or on its side (`landscape`). Validated and test-rendered first. If anything is wrong, nothing changes and the answer says why. |
| `remove_layout` | `layout` | Remove a layout that no frame is set to show. A standard one goes back to how it came instead. |
| `set_schedule` | `frame?`, `orientation?`, `always?`, `times?` | Which layouts a frame shows, and when. `always` is the one for all the time. `times` are those that take its place: `{"layout": "Morning", "days": [1, 2, 3, 4, 5], "from": "05:00", "to": "12:00"}` is weekday mornings. Without `days` it is every day, and without `from` and `to` the whole day. They must not overlap. `orientation` is `portrait`, `portrait-over` (upside down), `landscape` or `landscape-over`; without it, the way the frame stands now. It replaces what was set for that way. |
| `refresh` | | Fetch weather and calendars again and redraw now. |

Things worth telling your agent (the MCP server and `GET /api` say the same in their instructions):

- **The frame is slow on purpose.** It sleeps, and wakes at its own times. Every answer includes `frame.nextWake`, the moment the change becomes visible.
- **Content and layouts are shared.** A note or a list is there for every frame, and each frame shows it if its layout has a widget for it. A layout can be shown by several frames, and a change to it is on all of them. To change only one frame, add a layout under a new name and choose it with `set_schedule`. `frame` is a frame's name, from `get_board`. It can be left out when there is only one it could be.
- **A layout only shows what it has a widget for.** Notes always have a place (the notes widget, or the shared row). Lists, meals and countdowns need their widget; if the layout lacks it, the answer carries a `warning` saying so. The bundled `layouts/kitchen.json` has all of them.
- **Short texts.** Notes are cut at 80 characters, list items at 40, meals at 60. The frame is read from across a room.
- Notes with `until`, past dinners and finished countdowns disappear by themselves.

## Limits and safety

- At most 40 notes, 8 lists of 30 items, 21 days of meals, 20 countdowns, 40 layouts, and 8 times for each way a frame can stand.
- Tool calls are logged by name only. Arguments (what your notes say) are never written to the logs.
- Browsers on other sites cannot call `/mcp`: requests with a foreign `Origin` are refused.
- A broken layout cannot take the frame down. `set_layout` refuses what it cannot draw, and a stored layout that stops validating after an upgrade falls back to the standard one, with a line about it at the bottom of the image.
- Anyone with the token can change what the frames show. It cannot read the calendars, their addresses or the WiFi passwords through this API; `get_board` returns only what agents themselves put there, the people's names, the layouts and when each is shown.

## Where it is kept

In the Durable Object that runs everything (`FrameObject`), as a single JSON document with the rest of the content. The same notes, lists, meals and occasions are in the editor under **Content**. Two calls in a row ("add milk", "add eggs") each see the other's write. Every change goes through `applyOp` in `src/state/state.ts`, which is plain code with tests. `fixtures/agent.json` is an example of the agents' part; `pnpm render --state <file>` draws one.
