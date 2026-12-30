# Security

## Reporting a problem

Please don't open a public issue. Use **[Report a vulnerability](https://github.com/meffecta/frame/security/advisories/new)**, which only the maintainers can read. Say what you did and what happened, and leave out your own passwords and calendar addresses.

Fixes go to `main`. There are no older versions to maintain, so update to the latest: see [Updating](docs/deploy.md#updating).

## What protects your board

- **`FRAME_PASSWORD`** lets the frames fetch their images, and shows the images and the status in a browser. It changes nothing on the board. All frames have the same one.
- **`EDITOR_PASSWORD`** opens the editor: all content, the photos, and an export with the calendars' addresses. The frames don't have it. Without it the editor is off.
- Your address on `workers.dev` can be guessed, so the passwords are what keeps others out. Use long random ones, and not ones you use elsewhere.
- **`API_TOKEN`** opens the agent API and nothing else. Leave it empty if you don't use it.
- **The calendars' secret addresses** are stored in your own Cloudflare account, in the same database as the rest of the content. The editor takes them in and doesn't show them again. They come out in one way only: in the file you get with **Export**, which should be kept like a password. They are never shown on the board, in `/status`, to agents or in the logs.
- If an address has got into the wrong hands, make a new one in the calendar service and replace it in the editor.

## What to know

- The frame's firmware doesn't verify TLS certificates. Someone who controls the network the frame is on can get hold of the frame's login, and with it see your board, though not change it. Only use the frame on a network you trust.
- Whoever can put an event in a calendar you show can put text on your board.
