/// <reference types="cypress" />

export {};

const PATH = '/base-studies';
const PAGE_NAME = 'StudiesPage';

describe(PAGE_NAME, () => {
    beforeEach(() => {
        cy.clearLocalStorage();
        cy.intercept('GET', 'https://api.appzi.io/**', { fixture: 'appzi' }).as('appziFixture');
    });

    it('should load successfully', () => {
        cy.intercept('GET', `**/api/projects*`).as('realProjectsRequest');
        cy.intercept('GET', `**/api/base-studies/**`).as('realStudiesRequest');
        cy.visit(PATH);
    });

    describe('study type handoff', () => {
        beforeEach(() => {
            cy.intercept('GET', '**/api/base-studies/**', {
                fixture: 'baseStudies/baseStudiesWithResults',
            }).as('studiesRequest');
        });

        it('navigates with dataType=image when the image filter is active', () => {
            cy.visit(`${PATH}?dataType=image`);
            cy.wait('@studiesRequest');
            cy.contains('Hemispheric specialization').parents('tr').first().click();
            cy.url().should('include', '/base-studies/4JnokyihF8Ao');
            cy.url().should('include', 'dataType=image');
        });

        it('navigates with dataType=coordinate when the coordinate filter is active', () => {
            cy.visit(`${PATH}?dataType=coordinate`);
            cy.wait('@studiesRequest');
            cy.contains('Hemispheric specialization').parents('tr').first().click();
            cy.url().should('include', '/base-studies/4JnokyihF8Ao');
            cy.url().should('include', 'dataType=coordinate');
        });

        it('navigates without dataType when the All filter is active', () => {
            cy.visit(`${PATH}?dataType=all`);
            cy.wait('@studiesRequest');
            cy.contains('Hemispheric specialization').parents('tr').first().click();
            cy.url().should('include', '/base-studies/4JnokyihF8Ao');
            cy.url().should('not.include', 'dataType=');
        });
    });
    describe('modality filter', () => {
        beforeEach(() => {
            cy.intercept('GET', '**/api/base-studies/**', {
                fixture: 'baseStudies/baseStudiesWithResults',
            }).as('studiesRequest');
        });

        it('sends the modalities in the URL to the backend as repeated params', () => {
            cy.visit(`${PATH}?modality=fMRI&modality=EEG`);
            cy.wait('@studiesRequest')
                .its('request.url')
                .should('match', /modality=fMRI/)
                .and('match', /modality=EEG/);
        });

        it('puts the ticked modalities in the URL once the popper closes', () => {
            cy.visit(PATH);
            cy.wait('@studiesRequest');
            cy.contains('Modality (any of)').click();
            cy.contains('label', 'fMRI').click();
            cy.contains('label', 'EEG').click();
            cy.get('body').type('{esc}');
            cy.url().should('include', 'modality=fMRI').and('include', 'modality=EEG');
        });
    });
});
