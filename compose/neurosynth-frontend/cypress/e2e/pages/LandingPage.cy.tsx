/// <reference types="cypress" />

export {};

const PAGE_NAME = 'LandingPage';

describe(PAGE_NAME, () => {
    beforeEach(() => {
        cy.clearLocalStorage();
        cy.intercept('GET', 'https://api.appzi.io/**', { fixture: 'appzi' }).as('appziFixture');
        cy.intercept('GET', `**/api/base-studies/**`, {
            fixture: 'baseStudies/baseStudiesNoResults',
        }).as('baseStudiesFixture');
        cy.intercept('GET', `**/api/points/**`, { fixture: 'points' }).as('pointsFixture');
        cy.intercept('GET', `**/api/meta-analyses/**`, { statusCode: 404, body: {} }).as('metaAnalysesFixture');
    });

    it('should load successfully', () => {
        cy.visit('/').wait('@baseStudiesFixture').wait('@pointsFixture');
        cy.contains('Welcome to neurosynth compose');
        cy.contains('Neurosynth compose is supported by the following organizations:');
    });

    it('should show composing as the only live destination', () => {
        cy.visit('/');
        cy.contains('button', 'Compose it yourself').should('be.enabled');
        cy.contains('button', 'Explore meta-analyses').should('be.disabled').and('contain', 'Coming soon');
        cy.contains('button', 'Data stories').should('be.disabled').and('contain', 'Coming soon');
        cy.contains('button', 'Build one with Synthesizer').should('be.enabled').and('not.contain', 'Coming soon');
    });

    it('should show the static brain image when the concept maps cannot be loaded', () => {
        cy.viewport(1280, 800).visit('/');
        cy.get('img[src="/static/brain-analysis.png"]').should('be.visible');
    });

    it('should authenticate for real and stay on the landing page', () => {
        cy.login('real').visit('/');
        cy.contains('Welcome to neurosynth compose');
        cy.location('pathname').should('eq', '/');
    });

    it('should keep a signed-in user on the landing page and take them to their projects from compose', () => {
        cy.login('mocked').visit('/');
        cy.contains('Welcome to neurosynth compose');
        cy.location('pathname').should('eq', '/');
        cy.contains('button', 'Compose it yourself').click();
        cy.location('pathname').should('eq', '/projects');
    });

    it('should change the viewport property', () => {
        // md breakpoint is at 900px
        cy.visit('/').viewport(899, 750);
        cy.get('[data-testid="MenuIcon"]').should('be.visible');
        cy.get('img[src="/static/brain-analysis.png"]').should('not.exist');
        cy.get('canvas').should('not.exist');
    });
});
