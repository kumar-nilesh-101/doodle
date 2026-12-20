# Doodle

Practice for system design (HLD) and low level design (LLD) interview rounds. Open a problem and
start drawing or coding; check yourself afterwards against a checklist, a reference solution and,
for LLD, real tests. No AI judges anything.

- **HLD**: brief, whiteboard (Excalidraw), notes per interview step.
- **LLD**: a given interface, your code in Java, TypeScript or Go, public tests you run, follow-up
  stages that unlock when they pass, hidden tests when you finish, and a debugger.
- **Practice** mode has a suggested time and a timer you control. **Interview** mode counts down,
  then submits and locks the attempt.

## Layout

| Path | What |
|---|---|
| `apps/web` | React + Vite + Tailwind; Excalidraw; CodeMirror (Fira Code, ligatures) |
| `apps/api` | Fastify + Postgres; serves the built web app; relays debug sessions |
| `apps/runner` | Compiles, tests and debugs LLD code; runs in its own locked-down container |
| `packages/rounds` | Round definitions and shared types (a new round type starts here) |
| `packages/content` | Loads and validates `content/` |
| `content/` | Problems: markdown and YAML, plus code for LLD |
| `tools/` | `validate-content`, `verify-lld`, `fetch-toolchains` |

TypeScript runs directly on Node 26 (type stripping): no build step except the web app.

## Local development

Needs Node 26, Postgres, and for LLD: a JDK (21+), Go (1.24+) and Delve.

```sh
npm install
npm run toolchains                 # JUnit console + js-debug into apps/runner/.toolchains
createdb doodle && createdb doodle_test && createdb doodle_e2e

npm run dev:runner                 # :8788
RUNNER_URL=http://127.0.0.1:8788 npm run dev:api   # :8787, migrates on start
npm run dev:web                    # :5173, proxies /api
```

Or everything in Docker, with its own Postgres: `docker compose -f docker-compose.dev.yml up -d --build`
and open http://localhost:8787.

On macOS, debugging **Go** locally needs developer mode (`sudo DevToolsSecurity -enable`), or Delve
waits on a password prompt. The runner container doesn't have this problem.

## Tests

```sh
npm run typecheck
npm test                 # content, API (against doodle_test), runner and debugger
npm run content:check    # schemas and layout of content/
npm run catalog          # regenerate docs/catalog.md, the ranked, company-wise problem bank
npm run verify:lld       # every LLD reference passes all stages; every starter fails
npm run test:e2e         # Playwright: builds the web app, starts runner + API
```

Against the runner container (as CI does): `RUNNER_URL=… RUNNER_TOKEN=… npx vitest run apps/runner`
also runs the safety tests (output flood, memory hog, read-only tree, process bomb, endless loop),
and `node tools/verify-lld.ts --runner http://…` checks the content there.

## The debugger

The bug icon on a test runs that one test under a debugger, stopping at the breakpoints you set in
the gutter (or with F9). F5 continue, F10 step over, F11 step into, ⇧F11 step out, ⇧F5 stop.

```
browser ──WS /api/attempts/:id/debug──► API ──WS /debug──► runner ──DAP──► adapter
           (Debug Adapter Protocol)     (checks the attempt     (compiles, starts the adapter,
                                         is yours and open)      maps file paths)
```

| Language | Adapter |
|---|---|
| Go | Delve (`dlv dap`), `-test.run ^TestName$` |
| TypeScript | vscode-js-debug's DAP server, `node --test --test-name-pattern` in one process |
| Java | `apps/runner/adapters/java/DapServer.java`: our own small DAP server on JDI, running the JUnit console launcher on one method |

One session per user; it ends after 5 idle minutes or 15 in all.

## Writing content

The problem bank is [docs/catalog.md](docs/catalog.md): every problem, written or not, ranked by how
many companies reportedly ask it (FAANG counts double), plus each company's list with the source of
every tag. To write a backlog problem, add its folder and remove its entry from `backlog.yaml`;
then run `npm run catalog` (CI fails if the doc is stale).

```
content/companies.yaml                       company → problems, each with a source
content/backlog.yaml                         problems not written yet (v1: true = in the first 20 + 20)
content/hld/<id>/problem.md                  frontmatter + the brief
                 checklist.yaml              what an interviewer listens for, with why
                 reference/notes.md          (+ optional reference/board.excalidraw)
content/lld/<id>/problem.md, checklist.yaml, stages.yaml, reference/notes.md
                 <java|ts|go>/starter/       the files you start with
                              given/<stage>/ read-only files (a later stage may replace one)
                              tests/<stage>/public|hidden/
                              reference/     the solution (replaces the starter files)
```

LLD rules (checked by `content:check` and `verify:lld`):

- Files are **flat**: one folder per language, no packages. Names are unique across starter,
  given and tests. Java classes are in the default package.
- A follow-up only **adds** to the interface, so earlier stages' tests still compile.
- Test names are unique within a file. Java: plain `@Test` methods (no `@DisplayName`), one test
  class per file. TypeScript: `test()` from `node:test`. Go: `TestXxx` functions, unique across
  the package; a test file may use helpers from an earlier stage's file, not a later one.

## Deploying (homelab)

`docker-compose.yml` runs `doodle` (API + web) on the shared Postgres behind Caddy, and
`doodle-runner` on an internal network with no route out, a read-only filesystem, no
capabilities, and memory, CPU and process caps. Jenkins tests inside the runner image, builds
both images, pushes them to `localhost:5000` and deploys.

Once, by hand, on the server:

1. Create the role and database in the shared Postgres:
   `CREATE ROLE doodle LOGIN PASSWORD '<url-safe>'; CREATE DATABASE doodle OWNER doodle;`
2. Add to `/srv/secrets/secrets.env`: `DOODLE_DB_USER`, `DOODLE_DB_PASSWORD`, `DOODLE_DB_NAME=doodle`,
   `DOODLE_AUTH_PASSWORD`, `DOODLE_SESSION_SECRET` (32+ chars), `DOODLE_RUNNER_TOKEN`.
3. Clone to `/srv/projects/doodle` and link it: `ln -s /srv/projects/doodle /srv/homelab/apps/doodle`.
4. Caddy site `/srv/homelab/apps/caddy/sites/doodle.caddy` proxying `doodle.knilesh.dev` to
   `doodle:8787`, then `docker exec caddy caddy reload --config /etc/caddy/Caddyfile`.
5. Cloudflare tunnel: a published route for `doodle.knilesh.dev` → `https://localhost:443`, with
   Origin Server Name `doodle.knilesh.dev`.

To deploy by hand: `git pull` in `/srv/projects/doodle`, then
`scripts/safe-compose doodle up -d --build`. Jenkins deploys through `scripts/ci-deploy.sh`
once `doodle` is listed in `scripts/ci-apps.txt`.
