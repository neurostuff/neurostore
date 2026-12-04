# Scenarios to play with

The share page filled in the way a real draft would be, so you can try the UI by hand and see
whether a change broke a small, awkward case. Each scenario is a hand-written view of what the
server would send (`view.ts`), served by the same mocked API the Cypress specs use. Nothing needs a
backend or a database, and the made-up paper is the one `draft()` in
`cypress/fixtures/scenarios/build.ts` describes.

| Scenario | What it shows |
| --- | --- |
| `basic` | The everyday case, with a map of every type (t, z, F, effect, variance, other): one grouping suggested together, maps the author placed and approved, a matched F map, an empty analysis, and a grouping, a z map and an "other" map still in Unassigned. |
| `every-alert` | Every alert the page can raise, each on a map of its own, plus the submit step's reminders and the "an analysis is missing" note. |
| `one-map-multiple-analyses` | One z map on three analyses, not grouped with anything, read differently against each. |
| `one-map-multiple-analyses-autogrouped` | One t map on two analyses, autogrouped with an effect map that follows it onto both. |

## Playing

1. Start the page's dev server, from `store/outreach-frontend`: `npm run start:share` (port 3003).
2. In another terminal, with Node 22: `npm run cy:play`, then click a scenario in the Cypress window. The
   page opens in Chrome and the run pauses, so leave the browser open and click around. The mocked server
   keeps state (moves, approvals, removals) until you rerun.

The playground specs have no assertions and live outside `cypress/e2e`, so the normal runs
(`cy:e2e-browser`, `cy:e2e-headless`) never list or run them. If port 3003 is taken, pass the port and
the pattern together, because `--config` replaces the whole list:
`npm run cy:play -- --config specPattern=cypress/scenarios/playground/*.cy.ts,baseUrl=http://localhost:3004`.

## Adding one

1. Make a folder here with a `view.ts` that exports `scenario`, built with the helpers in
   `cypress/fixtures/scenarios/build.ts` (`draft`, `upload`, `fit`, the three ready-made analyses).
2. Add it to `index.ts`, and a spec beside the others in `cypress/scenarios/playground/` (copy one: it is two lines).
3. `cypress/e2e/scenarios.cy.ts` then checks it still opens. For anything a scenario promises to show, add an
   assertion there, as it does for `every-alert`.

The suggestions in a scenario (`on`, `by`, `fits`) are fixed data: nothing works out a match, so a scenario
shows the page's reaction to what the server says, not the matcher.
