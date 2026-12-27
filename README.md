# Duskline Pulse

Installable phone dashboard for one owner and one active notification device. Get a notification for a confirmed in-game sale or whenever total players rise from below your CCU target to the target or higher. Changing the target doesn't generate a retrospective alert.

## Setup

1. **Publish the web app** from this repository under Settings → Pages → Deploy from a branch → main → /docs. Only the static app belongs on GitHub Pages. Never put keys, phone subscriptions, game files or dashboard data in this repo.
2. **Connect Cloudflare Workers** to this repository at [Workers & Pages](https://dash.cloudflare.com/). Use the Free plan, project name `duskline-pulse`, repository root, no build command and deploy command `npx wrangler deploy`. The included Wrangler configuration creates the SQLite Durable Object and serves a second copy of the app on the Worker. No computer needs to stay on.
3. In the Worker's **Settings → Variables and Secrets** add two distinct **Secret** values, `OWNER_KEY` and `GAME_KEY`. Generate a different random 32-character or longer value for each with your password manager. Deploy the secrets. Keep them private. Use OWNER_KEY only in Pulse. Never enter a Roblox password. Copy your own Worker origin ending in `.workers.dev`.
4. **Connect Roblox.** The private Pulse place file already contains the server integration. In Studio select ServerScriptService → Paddock, add a String attribute named `PulseURL` and set it to the Worker origin, including https:// and no path. Enable Allow HTTP Requests in the experience settings. In Creator Dashboard → Duskline → Secrets, add `DusklinePulse` with the same value as GAME_KEY, restricted to your exact Worker hostname. Publish the right place after checking for newer changes. The bridge stays idle in Studio. It starts when an updated live server runs.
5. **On the phone** open [Duskline Pulse](https://vexscan.github.io/duskline-pulse/). On iPhone or iPad use Safari → Share → Add to Home Screen, then open the icon on iOS/iPadOS 16.4 or newer. On Android use Chrome → Install app or Add to Home screen. Tap Connect, enter your own Worker URL and OWNER_KEY, set the threshold, save changes, enable alerts and send a test. Use the same install address each time. Alternatively open the Worker address directly and enter only OWNER_KEY.

For **Remember this device**, install from the Worker address directly. Open the Home Screen app and choose the checkbox when you connect. A Secure, HttpOnly first-party cookie lasts up to 90 days. The owner key stays out of persistent browser storage. **Lock dashboard** signs out and revokes that session. Deleting app data, reinstalling, expiring the session or rotating the owner key may require another sign-in. The GitHub Pages copy uses a temporary sign-in. Its phone link opens the direct app.

**Preview alerts** shows sample banners locally. Use **Send test** on your paired phone for an actual Web Push test. To stop alerts use **Turn off here**. Enabling on a different device replaces the previous subscription. To revoke a lost phone, disable the switches, rotate OWNER_KEY in Cloudflare and pair a replacement phone.

## What the numbers mean

- Sales count server-confirmed game pass prompts and first-time developer product grants. Product R$ sums the gross amounts Roblox reported for developer products only. It excludes game passes, fees and refunds. It is not a balance. External pass sales can be missed. External product sales may arrive when the player joins. Use Creator Dashboard for accounting.
- **Roblox** uses the public player count for Duskline, checked about once a minute. The first sample establishes a baseline. Quick spikes between samples may be missed. This feed has no sales data. **Live** sums connected game servers instead. Each reports joins, departures, shutdown and a 45-second heartbeat. Servers without the update are excluded from this direct total. After 95 seconds without any reports the public feed takes over again. The chart shows per-minute peaks for the last hour. Daily totals reset at midnight UTC.
- The private monitor keeps the latest 40 events, one device subscription, the last hour of samples, and hashed receipt identifiers for deduplication. No player names or user IDs are sent. Server and receipt delivery is best effort. The relay retries temporary failures and suppresses duplicate receipts. Check free limits as the game grows.
- Keep the phone’s notification permission enabled. Locking the page doesn't turn off alerts. Check the monitor's Waiting indicator and the live game's HTTP setting if no activity appears. No purchase is needed for the test alert.

## Development

Node 22+ · `npm ci` · `npm test`. For local development use `npx wrangler dev` with disposable OWNER_KEY and GAME_KEY values in an ignored .dev.vars file. If forking, update the allowed Pages origin and the VAPID contact URL. Limit production deployment access to trusted maintainers.

[GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) · [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/) · [Workers Free limits](https://developers.cloudflare.com/workers/platform/limits/) · [Roblox secrets](https://create.roblox.com/docs/cloud-services/secrets) · [iOS Web Push](https://webkit.org/blog/13878/)
