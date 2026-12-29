# Security

## Reporting a problem

Please don't open a public issue. Use **[Report a vulnerability](https://github.com/meffecta/frame/security/advisories/new)**, which only the maintainers can read. Say what you did and what happened, and leave out your own passwords and calendar addresses.

Fixes go to `main`. There are no older versions to maintain, so update to the latest: see [Updating](docs/deploy.md#updating).

## What protects your board

- **`FRAME_PASSWORD`** lets the frame fetch its image, and shows the image and the status in a browser. It changes nothing on the board.
- **`EDITOR_PASSWORD`** opens the editor and the photos in it. The frame doesn't have it. Without it the editor is off.
- Your address on `workers.dev` can be guessed, so the passwords are what keeps others out. Use long random ones, and not ones you use elsewhere.
- **`API_TOKEN`** opens the agent API and nothing else. Leave it empty if you don't use it.
- **The calendars' secret addresses** are stored as secrets in your own Cloudflare account, and in `.dev.vars` if you deploy from your computer. They are never shown on the board, in `/status` or in the logs.

## What to know

- The frame's firmware doesn't verify TLS certificates. Someone who controls the network the frame is on can get hold of the frame's login, and with it see your board, though not change it. Only use the frame on a network you trust.
- Whoever can put an event in a calendar you show can put text on your board.
