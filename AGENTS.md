# AGENTS.md

- Verify changes with `pnpm check && pnpm typecheck && pnpm test`.
- Tweets live in Upstash Redis (`tweets:list` sorted set, `tweets:saved` sorted set, `tweet:meta:<id>`, and permanent `tweet:<id>` cache deleted only on removal).
- Keep realtime best-effort: never let a failed `publishTweetEvent` turn a successful storage write into an error response.
- Prefer Next.js Server Components for async data fetching; use Base UI (`@base-ui/react`) for UI primitives.
- External context: deployed on Vercel (auto-sync from production branch); auto-syncs with v0.app (`https://v0.app/chat/g3irQjK6slk`); issues live in GitHub Issues (external PRs are not a triage surface).
