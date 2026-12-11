/// <reference types="cypress" />

export {};

describe('Navbar', () => {
    beforeEach(() => {
        cy.clearLocalStorage();
        cy.intercept('GET', 'https://api.appzi.io/**', { fixture: 'appzi' }).as('appziFixture');
        cy.intercept('GET', `**/api/base-studies/**`, { fixture: 'baseStudies/baseStudiesNoResults' });
        cy.intercept('GET', `**/api/points/**`, { fixture: 'points' });
        cy.intercept('GET', `**/api/meta-analyses/**`, { statusCode: 404, body: {} });
        cy.intercept(
            { method: 'GET', pathname: '/api/projects' },
            { body: { metadata: { total_count: 0 }, results: [] } }
        );
        cy.intercept(
            { method: 'GET', pathname: '/api/meta-analyses' },
            { body: { metadata: { total_count: 0 }, results: [] } }
        );
    });

    describe('desktop', () => {
        beforeEach(() => {
            cy.viewport(1280, 800);
        });

        it('lays out the destinations with unbuilt pages disabled', () => {
            cy.visit('/');
            cy.get('header').within(() => {
                cy.contains('neurosynth').closest('a').should('have.attr', 'href', '/');
                cy.contains('neurosynth compose').should('not.exist');
                cy.contains('button', 'explore').should('be.disabled');
                cy.contains('button', 'compose').should('be.enabled');
                cy.contains('button', 'data stories').should('be.disabled');
                cy.contains('button', 'team').should('be.disabled');
                cy.contains('button', 'help').should('be.enabled');
                cy.contains('button', 'Sign In/Sign Up').should('be.visible');
                cy.contains(/new project/i).should('not.exist');
                cy.contains(/my projects/i).should('not.exist');
            });
        });

        it('shows coming soon on the disabled explore button', () => {
            cy.visit('/');
            cy.get('header').contains('button', 'explore').parent().trigger('mouseover');
            cy.get('[role="tooltip"]').should('contain', 'Coming soon');
        });

        it('opens studies from the explore menu, with decode and location search coming soon', () => {
            cy.visit('/');
            cy.get('button[aria-label="Open explore menu"]').click();
            cy.get('[role="menu"]').within(() => {
                cy.contains('[role="button"]', 'Decode').should('have.attr', 'aria-disabled', 'true');
                cy.contains('[role="button"]', 'Location search').should('have.attr', 'aria-disabled', 'true');
                cy.contains(/meta-analyses/i).should('not.exist');
                cy.contains('Studies').click();
            });
            cy.location('pathname').should('eq', '/base-studies');
        });

        it('opens my projects from the compose menu when signed in', () => {
            cy.login('mocked').visit('/');
            cy.get('header').contains('button', 'compose').click();
            cy.get('[role="menu"]').within(() => {
                cy.contains('[role="button"]', 'My meta-analyses').should('have.attr', 'aria-disabled', 'true');
                cy.contains('My projects').click();
            });
            cy.location('pathname').should('eq', '/projects');
            cy.contains('h4', 'My Projects').parent().contains('button', 'NEW PROJECT');
        });
    });

    describe('mobile', () => {
        beforeEach(() => {
            cy.viewport(390, 844);
        });

        it('mirrors the navbar in the drawer', () => {
            cy.login('mocked').visit('/');
            cy.get('[data-testid="MenuIcon"]').click();
            cy.get('.MuiDrawer-paper').within(() => {
                cy.contains('EXPLORE').click();
                cy.contains('[role="button"]', 'DECODE').should('have.attr', 'aria-disabled', 'true');
                cy.contains('[role="button"]', 'LOCATION SEARCH').should('have.attr', 'aria-disabled', 'true');
                cy.contains('[role="button"]', 'DATA STORIES').should('have.attr', 'aria-disabled', 'true');
                cy.contains('[role="button"]', 'TEAM').should('have.attr', 'aria-disabled', 'true');
                cy.contains('COMPOSE').click();
                cy.contains('[role="button"]', 'MY META-ANALYSES').should('have.attr', 'aria-disabled', 'true');
                cy.contains('MY PROJECTS').click();
            });
            cy.location('pathname').should('eq', '/projects');
            cy.document().then((doc) => {
                expect(doc.documentElement.scrollWidth).to.be.at.most(390);
            });
        });
    });
});
