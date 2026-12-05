/// <reference types="cypress" />

import type { CyHttpMessages } from 'cypress/types/net-stubbing';

// How the project page saves: edits are debounced into one PUT, a failed PUT is retried, and leaving the project
// waits for unsent edits. Everything is stubbed, so no backend is needed.

const PATH = '/projects/abc123';

describe('Project save queue', () => {
    let putCount = 0;
    let getWithoutProvenanceCount = 0;

    beforeEach(() => {
        putCount = 0;
        getWithoutProvenanceCount = 0;

        cy.clearLocalStorage();
        cy.intercept('GET', 'https://api.appzi.io/**', { fixture: 'appzi' }).as('appziFixture');
        cy.intercept('POST', `https://www.google-analytics.com/*/**`, {}).as('googleAnalyticsFixture');
        cy.intercept('GET', `**/api/studysets/*`, { fixture: 'studyset' }).as('studysetFixture');
        cy.intercept('GET', `**/api/projects/*`, (req) => {
            // the pre-save "is the server copy newer?" check must not download the whole provenance
            if (req.url.includes('include_provenance=false')) getWithoutProvenanceCount += 1;
            req.reply({ fixture: 'ProjectPage/projectAtExtraction' });
        }).as('projectFixture');
    });

    // `respond` may reply itself and return true; otherwise the PUT gets the success fixture
    const stubPut = (respond?: (count: number, req: CyHttpMessages.IncomingHttpRequest) => boolean | void) =>
        cy
            .intercept('PUT', `**/api/projects/*`, (req) => {
                putCount += 1;
                if (respond?.(putCount, req)) return;
                req.reply({ fixture: 'projects/projectPut' });
            })
            .as('updateProject');

    it('sends one PUT for rapid edits, with the final value', () => {
        stubPut();
        cy.login('mocked');
        cy.visit(PATH).wait('@projectFixture');

        cy.contains('button', 'Public').click();
        cy.contains('button', 'Private').click();

        cy.wait('@updateProject').then((res) => {
            assert.isFalse(res.request.body.public);
        });
        // an absence cannot be awaited: wait past the 2.5 s debounce window to prove no second PUT follows
        // eslint-disable-next-line cypress/no-unnecessary-waiting
        cy.wait(3500).then(() => {
            expect(putCount).to.equal(1);
        });
    });

    it('checks the server copy with a small request before it saves', () => {
        stubPut();
        cy.login('mocked');
        cy.visit(PATH).wait('@projectFixture');

        cy.contains('button', 'Public').click();
        cy.wait('@updateProject').then(() => {
            expect(getWithoutProvenanceCount).to.equal(1);
        });
    });

    it('retries a failed save and then succeeds, without losing the edit', () => {
        stubPut((count, req) => {
            if (count > 2) return false;
            req.reply({ statusCode: 500, body: { message: 'server error' } });
            return true;
        });
        cy.login('mocked');
        cy.visit(PATH).wait('@projectFixture');

        cy.contains('button', 'Public').click();
        cy.wait('@updateProject', { timeout: 15000 });
        cy.wait('@updateProject', { timeout: 15000 });
        cy.wait('@updateProject', { timeout: 15000 }).then((res) => {
            expect(res.response?.statusCode).to.equal(200);
            assert.isTrue(res.request.body.public);
        });
    });

    it('holds navigation out of the project until the save has finished', () => {
        stubPut((_count, req) => {
            req.reply({ fixture: 'projects/projectPut', delay: 1500 });
            return true;
        });
        cy.login('mocked');
        cy.visit(PATH).wait('@projectFixture');

        cy.contains('button', 'Public').click();
        cy.contains('button', 'my projects').click();

        cy.contains('Saving your changes').should('be.visible');
        cy.location('pathname').should('include', PATH);

        cy.wait('@updateProject');
        cy.location('pathname').should('eq', '/projects');
        cy.contains('Saving your changes').should('not.exist');
    });

    it('keeps the user on the page when the save cannot be made', () => {
        stubPut((_count, req) => {
            req.reply({ statusCode: 422, body: { message: 'invalid' } });
            return true;
        });
        cy.login('mocked');
        cy.visit(PATH).wait('@projectFixture');

        cy.contains('button', 'Public').click();
        cy.contains('button', 'my projects').click();

        cy.contains('Your changes could not be saved').should('be.visible');
        cy.location('pathname').should('include', PATH);

        cy.contains('button', 'Stay on this page').click();
        cy.contains('Your changes could not be saved').should('not.exist');
        cy.location('pathname').should('include', PATH);
    });

    it('does not interrupt navigation when there is nothing unsent', () => {
        stubPut();
        cy.login('mocked');
        cy.visit(PATH).wait('@projectFixture');

        cy.contains('button', 'my projects').click();
        cy.location('pathname').should('eq', '/projects');
        cy.contains('Saving your changes').should('not.exist');
    });
});
