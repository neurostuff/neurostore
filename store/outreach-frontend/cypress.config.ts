import { defineConfig } from 'cypress';

// End-to-end tests of the author's share page (src/share). The backend is mocked with
// cy.intercept, so the only thing that has to be running is `npm run start:share` (port 3003).
export default defineConfig({
    e2e: {
        baseUrl: 'http://localhost:3003',
        specPattern: 'cypress/e2e/**/*.cy.ts',
        supportFile: 'cypress/support/e2e.ts',
        fixturesFolder: 'cypress/fixtures',
        viewportWidth: 1280,
        viewportHeight: 900,
        defaultCommandTimeout: 8000,
        requestTimeout: 8000,
        video: false,
        screenshotOnRunFailure: true,
    },
});
