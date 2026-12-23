# Dandori

A Next.js app with an MCP endpoint, on Vercel and Supabase. What to build is in [the v1 spec, issue #12](https://github.com/matheus-sancha/Dandori/issues/12), and its sub-issues are the tickets. Set-up and settings are in `README.md`.

## Commands

| Command | Does |
|---|---|
| `npm run dev` | Runs the app at http://localhost:3000 |
| `npm run check` | Runs everything a pull request must pass: lint, type check and tests |
| `npx vitest run tests/mcp.test.ts` | Runs one test file |
| `npm run db:migrate` | Applies new migrations to the database in `DATABASE_URL` |

The tests build the app and call it over HTTP, with a stand-in for Supabase's sign-in service and a real Postgres.

## Where things go

| Folder | Holds |
|---|---|
| `src/app/` | Pages and HTTP routes, kept thin |
| `src/server/` | Code that runs only on the server. `session.ts` says who is signed in |
| `src/mcp/tools.ts` | The tools agents can call |
| `db/migrations/` | Database changes. Read its `README.md` before adding one |

## Rules

- This repository is public. No keys, no tokens, and only made-up people and projects in tests and examples.
- Ask `session.ts` who someone is. Never read it from `user_metadata`, which people can edit themselves.
- Send people only to addresses that pass through `safeReturnPath` or come from Supabase.
- When a setting, a command or a set-up step changes, update `README.md` in the same pull request.
