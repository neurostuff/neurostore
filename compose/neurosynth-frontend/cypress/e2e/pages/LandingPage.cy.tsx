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
        cy.intercept(
            { method: 'GET', pathname: '/api/projects' },
            { body: { metadata: { total_count: 0 }, results: [] } }
        ).as('projectsFixture');
        cy.intercept(
            { method: 'GET', pathname: '/api/meta-analyses' },
            { body: { metadata: { total_count: 0 }, results: [] } }
        ).as('metaAnalysesFixtureList');
    });

    it('should load successfully', () => {
        cy.visit('/').wait('@baseStudiesFixture').wait('@pointsFixture');
        cy.contains('Welcome to neurosynth');
        cy.contains('Neurosynth is supported by the following organizations:');
    });

    it('should show composing as the only live destination', () => {
        cy.visit('/');
        cy.contains('button', 'Compose it yourself').should('be.enabled');
        cy.contains('button', 'Meta-analyses').should('be.disabled').and('contain', 'Coming soon');
        cy.contains('button', 'Data stories').should('not.exist');
        cy.contains('button', 'Build one with Synthesizer').should('be.disabled').and('contain', 'Coming soon');
    });

    it('should show the static brain image when the concept maps cannot be loaded', () => {
        cy.viewport(1280, 800).visit('/');
        cy.get('img[src="/static/brain-analysis.png"]').should('be.visible');
    });

    it('should authenticate for real and show the personal hub', () => {
        cy.login('real').visit('/');
        cy.contains('button', 'Compose it yourself');
        cy.contains('Welcome to neurosynth').should('not.exist');
        cy.location('pathname').should('eq', '/');
    });

    it('should show a signed-in user with no projects the personal hub and start a new project from compose', () => {
        cy.login('mocked').visit('/').wait('@projectsFixture');
        cy.contains('Welcome to neurosynth').should('not.exist');
        cy.contains('Neurosynth is supported by the following organizations:').should('not.exist');
        cy.contains('section', 'Recent projects').within(() => {
            cy.contains('No projects yet');
            cy.contains('button', 'NEW PROJECT').should('be.visible');
            cy.contains('button', 'View all projects').should('not.exist');
        });
        cy.contains('Your meta-analyses').should('not.exist');
        cy.contains('coordinates').should('not.exist');
        cy.contains('button', 'Meta-analyses').should('be.disabled').and('contain', 'Coming soon');
        cy.contains('button', 'Compose it yourself').should('contain', 'Start a new project').click();
        cy.get('[role="dialog"]').within(() => {
            cy.contains('Create Project');
            cy.contains('button', /create new project/i).should('be.visible');
            cy.contains('button', /cancel/i).click();
        });
        cy.get('[role="dialog"]').should('not.exist');
        cy.location('pathname').should('eq', '/');
    });

    it('should show a signed-in user their recent projects and open one', () => {
        cy.fixture('projects/project').then((project) => {
            cy.intercept(
                { method: 'GET', pathname: '/api/projects' },
                {
                    body: {
                        metadata: { total_count: 2 },
                        results: [
                            project,
                            {
                                ...project,
                                id: 'second-project',
                                name: 'Second project',
                                provenance: {
                                    ...project.provenance,
                                    metaAnalysisMetadata: { canEditMetaAnalyses: false },
                                },
                            },
                        ],
                    },
                }
            ).as('recentProjectsFixture');
        });

        cy.login('mocked').visit('/').wait('@recentProjectsFixture');
        cy.contains('Recent projects');
        cy.contains('button', 'Second project').should('contain', 'Updated').and('contain', 'Curation');
        cy.contains('button', 'View all projects').click();
        cy.location('pathname').should('eq', '/projects');

        cy.visit('/').wait('@recentProjectsFixture');
        cy.contains('button', 'Second project').click();
        cy.location('pathname').should('match', /^\/projects\/second-project/);
    });

    it("should list a signed-in user's meta-analyses on their project's card and open one", () => {
        cy.fixture('projects/project').then((project) => {
            cy.intercept(
                { method: 'GET', pathname: '/api/projects' },
                {
                    body: {
                        metadata: { total_count: 1 },
                        results: [{ ...project, meta_analyses: ['meta-analysis-1', 'meta-analysis-2'] }],
                    },
                }
            ).as('recentProjectsFixture');
        });
        cy.intercept(
            { method: 'GET', pathname: '/api/meta-analyses' },
            {
                body: {
                    metadata: { total_count: 2 },
                    results: [
                        { id: 'meta-analysis-1', name: 'First', updated_at: '2025-03-04T12:00:00+00:00' },
                        { id: 'meta-analysis-2', name: 'Second', updated_at: '2025-03-05T12:00:00+00:00' },
                    ],
                },
            }
        ).as('projectMetaAnalysesFixture');

        cy.login('mocked').visit('/').wait('@recentProjectsFixture').wait('@projectMetaAnalysesFixture');
        cy.contains('button', 'Bulk import test').should('contain', 'Meta Analyses (2)');
        cy.contains('Your meta-analyses').should('not.exist');
        cy.get('ul[aria-label="Meta-analyses in Bulk import test"] a').should('have.length', 2);
        cy.contains('a', 'First').click();
        cy.location('pathname').should('match', /^\/projects\/[^/]+\/meta-analyses\/meta-analysis-1$/);
    });

    it('should stack the personal hub without sideways scrolling at 390px', () => {
        cy.fixture('projects/project').then((project) => {
            cy.intercept(
                { method: 'GET', pathname: '/api/projects' },
                {
                    body: {
                        metadata: { total_count: 4 },
                        results: [1, 2, 3, 4].map((n) => ({ ...project, id: `p${n}` })),
                    },
                }
            ).as('recentProjectsFixture');
        });

        cy.viewport(390, 844).login('mocked').visit('/').wait('@recentProjectsFixture');
        cy.contains('Recent projects');
        cy.contains('button', 'Compose it yourself').should('be.visible');
        cy.document().then((doc) => {
            expect(doc.documentElement.scrollWidth).to.be.at.most(390);
        });
    });

    it('should change the viewport property', () => {
        // md breakpoint is at 900px
        cy.visit('/').viewport(899, 750);
        cy.get('[data-testid="MenuIcon"]').should('be.visible');
        cy.get('img[src="/static/brain-analysis.png"]').should('not.exist');
        cy.get('canvas').should('not.exist');
    });
});
