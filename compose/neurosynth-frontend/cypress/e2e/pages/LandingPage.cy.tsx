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
        ).as('userMetaAnalysesFixture');
    });

    it('should load successfully', () => {
        cy.visit('/').wait('@baseStudiesFixture').wait('@pointsFixture');
        cy.contains('Welcome to neurosynth');
        cy.contains('Neurosynth is supported by the following organizations:');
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

    it('should authenticate for real and show the personal hub', () => {
        cy.login('real').visit('/');
        cy.contains('button', 'Compose it yourself');
        cy.contains('Welcome to neurosynth').should('not.exist');
        cy.location('pathname').should('eq', '/');
    });

    it('should show a signed-in user with no projects the personal hub and take them to their projects from compose', () => {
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
        cy.contains('button', 'Explore meta-analyses').should('be.disabled').and('contain', 'Coming soon');
        cy.contains('button', 'Compose it yourself').click();
        cy.location('pathname').should('eq', '/projects');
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

    it('should show a signed-in user their meta-analyses and open one', () => {
        cy.intercept({ method: 'GET', pathname: '/api/meta-analyses' }, (req) => {
            if (!req.query.user_id) {
                req.reply({ body: { metadata: { total_count: 0 }, results: [] } });
                return;
            }
            req.reply({
                body: {
                    metadata: { total_count: 1 },
                    results: [
                        {
                            id: 'user-meta-analysis',
                            name: 'My working memory meta-analysis',
                            project: 'user-project',
                            updated_at: '2025-03-04T12:00:00+00:00',
                        },
                    ],
                },
            });
        }).as('recentMetaAnalysesFixture');

        cy.login('mocked').visit('/');
        cy.wait('@recentMetaAnalysesFixture').its('request.query').should('include.keys', ['user_id', 'page_size']);
        cy.contains('Your meta-analyses');
        cy.contains('button', 'My working memory meta-analysis').should('contain', 'Updated').click();
        cy.location('pathname').should('eq', '/projects/user-project/meta-analyses/user-meta-analysis');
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
