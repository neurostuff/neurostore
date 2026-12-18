# 0027. The Compose frontend uses a react-router data router instead of `<BrowserRouter>`

Status: accepted, built (neurostuff/neurostore#2010)

## Context

The navigation guard in ADR 0025 holds an in-app navigation until the save queue has flushed. It uses
react-router's `useBlocker`, which throws under `<BrowserRouter>`, because it only works in a data router.

## Decision

- `compose/neurosynth-frontend/src/index.tsx` builds `createBrowserRouter` with one catch-all route
  (`path: '*'`) whose element is the existing providers and `<App />`, and renders `<RouterProvider>`.
- That route renders the existing `<Routes>` tree in `BaseNavigation` unchanged. No route, loader or action
  was added or moved, and the `useNavigate` calls and other router hooks work as before.
- `Auth0Provider` stays outside the router.
- The guard (`components/ProjectNavigationGuard`) is mounted once, in `App.tsx`, because a data router allows
  one blocker at a time.

## Consequences

- Navigation now goes through React transitions, so its timing is slightly different. This was checked with
  the new save queue Cypress spec, four existing Cypress specs (22 tests), and by a reviewer against a real
  backend.
- A second guard, for example if the study store adopts the queue later, must share the one blocker instead
  of adding another `useBlocker`.
- A `<Navigate>` redirect that leaves a project while its queue is not idle is held as well. Logging out
  sends the whole page to Auth0, so it is not held. The browser's leave-site warning shows instead.
- Specs that wrap components in `MemoryRouter` are not affected.

## Rejected

- **Keeping `<BrowserRouter>` and catching link clicks, `navigate()` calls and the back button by hand.** The
  back button cannot be cancelled cleanly, because the URL has already changed, and any navigation path that
  was not wrapped would get past the guard.
- **No in-app guard, relying on the tab-close warning.** Navigation would not wait for the save, and a failed
  save would not keep the user on the page.
