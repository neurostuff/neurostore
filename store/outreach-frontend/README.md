# Neurostore outreach: the admin panel and the author's page

Two apps for SPAM, the NeuroVault outreach pilot, built as separate bundles:

- the **admin panel** (`src/`, `index.html`), served under `/outreach/`, calling the
  outreach API at `/api/outreach`;
- the **author's page** (`src/share/`, `share/`), served under `/share/`, where an author
  opens their link, uploads their maps and submits, calling `/api/share`.

Both APIs are in `store/backend/neurostore/outreach/`, mounted in the store backend outside
the OpenAPI spec. The public bundle ships none of the admin panel's code.

Admins are the Auth0 users whose subs are listed in the backend's `OUTREACH_ADMINS`. In
development the panel can instead sign in with the backend's `OUTREACH_DEV_PASSWORD`,
which the backend honours only when `ENV` is `development` or `testing`.

Deploying it is in [docs/outreach/DEPLOY.md](../../docs/outreach/DEPLOY.md).

## Running in development

1. Copy `.env.example` to `.env.development.local` (it signs in with the dev password).
2. Set `OUTREACH_DEV_PASSWORD` for the store backend and make it reachable, then start the
   panel (port 3002), naming the backend if it is not on `localhost:8000`:
   `OUTREACH_API_PROXY=http://localhost:8000 npm start`
3. Open http://localhost:3002/outreach/
4. For the author's page, start its dev server too (port 3003): `npm run start:share`, and
   set the backend's `OUTREACH_SHARE_URL=http://localhost:3003/share/#` so the links the
   panel makes open it. "Preview author page" on a draft opens it without recording anything.

The build needs Node 22. Without it locally, use a throwaway container from the repo root:

    docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD:/repo" -w /repo/store/outreach-frontend node:22 sh -c "npm ci && npm run build"

## End-to-end tests (Cypress)

Cypress tests the author's share page (`src/share/`) in a real browser against a **mocked
backend**: every `/api/share/*` call is answered by `cy.intercept` with a small stateful fake,
so no Docker, database or API is needed. They need Node 22 (see above); with an older Node,
install one first (nvm, fnm, volta, `n`).

1. `npm install` (the first run downloads the Cypress binary; `npm run cy:install` repeats it).
2. Start the page's dev server: `npm run start:share` (port 3003, page at `/share/`).
3. In another terminal, from `store/outreach-frontend`:
   - `npm run cy:e2e-headless` runs every spec headless;
   - `npm run cy:e2e-headless-single -- cypress/e2e/submit.cy.ts` runs one spec;
   - `npm run cy:e2e-browser` opens the interactive runner in Chrome.

If port 3003 is taken, start the server on another port and pass it in:
`npx cypress run --config baseUrl=http://localhost:3004`. In an embedded terminal where Cypress
fails with `bad option: --smoke-test`, prefix the command with `env -u ELECTRON_RUN_AS_NODE`.

To try the page by hand on ready-made cases (a map on several analyses, every alert at once, and more),
see [cypress/scenarios/README.md](cypress/scenarios/README.md): `npm run cy:play`.

How it is laid out, under `cypress/`:

- `e2e/*.cy.ts`: one spec per area of the page (landing and links, folder upload, loose files,
  refusals and removal, approve and reject, move and unassign, autogrouping, multi-analysis,
  feedback dialogs, submit). `partial-failure.cy.ts` is skipped on purpose (known bug).
- `support/fakeShare.ts`: the fake API. It applies each request exactly as sent (a PATCH sets the
  upload's `analysis_keys`, `confirm_keys`, `map_type`) and has no matching logic; it records every
  request so specs assert request bodies and upload query strings (`filename`, `path`).
- `fixtures/scenarios/<name>/view.ts`: the view the server shows for a scenario, typed against
  `src/share/types.ts` (so API drift fails `npm run typecheck`), with static `maps/*.nii.gz` files
  (a few hundred bytes each, committed, never generated at test time). Suggestions come from these
  views; `arriving` entries say what the server answers as each file is uploaded.
- `support/files.ts`: choosing files. Cypress cannot set `webkitRelativePath`, so `chooseFolder`
  builds the `File` objects in the page's window, defines `webkitRelativePath` on each, fills the
  real `<input webkitdirectory>` through a `DataTransfer` and fires `change`; the page's own
  folder handling and upload code then run unchanged. `chooseLoose` does the same for loose files
  and can fake a file's `size` (the 200 MB refusal is client-side, so no big file is created).

## Scripts

- `npm run test`: unit tests (Vitest)
- `npm run typecheck`: TypeScript without emit (the app, then the Cypress code)
- `npm run lint`: ESLint
- `npm run build`: typecheck and production builds into `dist/` (the panel) and
  `dist-share/` (the author's page), which the store's nginx serves at `/outreach/` and
  `/share/`
- `npm run cy:e2e-headless`: Cypress end-to-end tests (see above)
