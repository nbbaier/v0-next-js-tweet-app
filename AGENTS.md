# AGENTS.md

## Commands

| Command | Purpose |
|---------|---------|
| `pnpm dev` | Start development server |
| `pnpm build` | Type check + Next.js build |
| `pnpm start` | Production server |
| `pnpm check` | Biome/Ultracite linting |
| `pnpm fix` | Biome/Ultracite autofix |
| `pnpm typecheck` | TypeScript type check (`tsrs --noEmit`) |
| `pnpm test` | Run Vitest suites |
| `pnpm verify` | Run check, typecheck and test in parallel locally |
| `biome format --write .` | Format code |

For quick lint feedback while editing, pass specific paths to `pnpm check` (for example, `pnpm check lib/fxtwitter.ts`). Run the full checks before committing. Use separate commands when debugging failures or working on a resource-constrained machine.

## Tech Stack

- **Framework**: Next.js 16.x (App Router), React 19.x, TypeScript 6.x
- **Styling**: Tailwind CSS 4.x, Base UI, next-themes (dark mode)
- **Database**: Upstash Redis (tweet storage + caching)
- **Realtime**: Upstash Realtime with SSE
- **Code Quality**: Biome (Ultracite preset)

## Project Structure

```
/app              # Routes + API routes
/components       # React components
/hooks            # Custom hooks (use-realtime-tweets.ts)
/lib
  /utils.ts       # cn() helper
  /tweet-*.ts     # Service, cache, config, storage, realtime
/public           # Static assets
```

## Key Files

| File | Purpose |
|------|---------|
| `lib/tweet-service.ts` | Tweet CRUD operations |
| `lib/fxtwitter.ts` | Fetches tweet content from the FxTwitter API, mapped to react-tweet's `Tweet` |
| `lib/tweet-storage.ts` | Redis sorted set storage |
| `lib/tweet-cache.ts` | Redis caching layer |
| `lib/tweet-realtime.ts` | SSE event emission |
| `lib/realtime.ts` | Upstash Realtime schema |
| `hooks/use-realtime-tweets.ts` | Client-side realtime hook |
| `app/api/tweets/route.ts` | POST/GET tweets |
| `app/api/tweets/[id]/route.ts` | DELETE/PATCH tweets |
| `app/api/realtime/route.ts` | SSE endpoint |

## Environment Variables

```bash
UPSTASH_KV_KV_REST_API_URL=      # Upstash Redis URL
UPSTASH_KV_KV_REST_API_TOKEN=    # Upstash Redis token
TWEET_API_SECRET=                # API auth secret
```

## Code Style

- **Formatting**: Biome (Ultracite preset) with 2-space indentation, double quotes, auto-organized imports
- **TypeScript**: Strict mode, explicit types, avoid `any`
- **Naming**: PascalCase components, camelCase functions, kebab-case files
- **Styling**: Tailwind utilities, `cn()` helper, dark mode via `next-themes`
- **API Responses**: `{ success: boolean, error?: string }` format

## Realtime Events

Channel: `"tweets"` (global feed)

| Event | Payload |
|-------|---------|
| `tweet.added` | `{ tweet }` |
| `tweet.updated` | `{ tweet }` |
| `tweet.removed` | `{ id }` |
| `tweet.seen` | `{ tweetId, seen }` |
| `tweet.saved` | `{ tweetId, saved }` |

**Note**: `hooks/use-realtime-tweets.ts` calls `useRealtime()` (`@upstash/realtime` 1.x) once per event type. These calls share the single SSE connection owned by `RealtimeProvider` (`components/providers.tsx`), so they don't open extra connections. Connection status is provider-wide, and the library has no manual reconnect (it retries on its own).

## Common Tasks

**Locate Playwright for browser checks**

Prefer the session's browser tools when available. For a Node script, run this from the script's directory to see which Playwright entry points Node can load.

```sh
node -e '
for (const name of ["playwright", "playwright-core", "@playwright/test"]) {
  try { console.log(require.resolve(name)) } catch (error) {
    if (error.code !== "MODULE_NOT_FOUND") throw error
  }
}'
```

No output means none resolves here. If a standalone script needs Playwright, use a dedicated temporary project with an explicit version. Avoid recursive searches through unrelated checkouts or package caches.

**Add a new component:**
1. Create in `/components`
2. Use PascalCase filename
3. Use Base UI primitives for accessibility

**Add an API endpoint:**
1. Create route in `/app/api/...`
2. Return `{ success, error? }` JSON
3. Use proper HTTP status codes

**Check the FxTwitter adapter offline**

Run `pnpm test lib/fxtwitter.test.ts` for mapping and react-tweet compatibility, including links, quotes, photos and MP4 selection. Use live probes only when you need current upstream responses or real feed coverage.

**Modify tweet logic:**
1. Update service in `lib/tweet-service.ts`
2. Storage changes go in `lib/tweet-storage.ts`
3. Emit realtime events via `lib/tweet-realtime.ts`

**Wait for local dev server readiness**

Start `pnpm dev --hostname 127.0.0.1 --port 39108` on a free port in a separate terminal. Before a smoke test, run this Bash block with the same port. It probes a static file without fetching tweets. Check the actual page or API separately after it succeeds.

```bash
(
  for attempt in {1..100}; do
    curl -fs --max-time 2 http://127.0.0.1:39108/icon.svg -o /dev/null && exit 0
    sleep 0.1
  done
  echo "Dev server did not serve icon.svg" >&2
  exit 1
)
```

**Test API locally:**
```bash
curl -X POST http://localhost:3000/api/tweets \
  -H "Content-Type: application/json" \
  -d '{"url":"https://twitter.com/user/status/ID","secret":"your-secret"}'
```

## Important Notes

- Auto-syncs with v0.app: https://v0.app/chat/g3irQjK6slk
- Deployed on Vercel (auto-sync from production branch)
- Biome handles most formatting automatically - run `pnpm check` before committing
- React 19: Use ref as prop (no `forwardRef`)
- Next.js: Use Server Components for async data fetching

## Agent skills

### Issue tracker

Issues live in GitHub Issues (`nbbaier/v0-next-js-tweet-app`) via the `gh` CLI; external PRs are not a triage surface. See `docs/agents/issue-tracker.md`.

### Triage labels

Default label vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout — one `GLOSSARY.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.
