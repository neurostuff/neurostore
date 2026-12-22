/// <reference types="cypress" />

import type { CyHttpMessages } from 'cypress/types/net-stubbing';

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
            if (req.url.includes('include_provenance=false')) getWithoutProvenanceCount += 1;
            req.reply({ fixture: 'ProjectPage/projectAtExtraction' });
        }).as('projectFixture');
    });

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
        cy.contains('button', 'Public').should('be.visible');
        cy.clock(null, ['setTimeout', 'clearTimeout']);

        cy.contains('button', 'Public').click();
        cy.contains('button', 'Private').click();
        cy.tick(2500);

        cy.wait('@updateProject').then((res) => {
            assert.isFalse(res.request.body.public);
        });
        cy.tick(5000);
        cy.get('[data-testid="CloudDoneIcon"]')
            .should('exist')
            .then(() => {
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

describe('Project save requests', () => {
    const USER = 'auth0|62e0e6c9dd47048572613b4d';
    const LOADED_AT = '2025-06-09T21:27:10.591441+00:00';

    type TSentProject = {
        provenance: { curationMetadata: { columns: { stubStudies: unknown[] }[]; imports: { id: string }[] } };
    };
    let requests: { method: string; url: string; body: TSentProject; repliedUpdatedAt?: string }[] = [];
    let serverUpdatedAt = LOADED_AT;
    let saveCount = 0;

    const nextUpdatedAt = () => {
        saveCount += 1;
        serverUpdatedAt = new Date(Date.parse(LOADED_AT) + saveCount * 1000).toISOString();
        return serverUpdatedAt;
    };

    const fakeServer = (fixture: string, stubsReply?: (req: CyHttpMessages.IncomingHttpRequest) => boolean | void) => {
        cy.fixture(fixture).then((raw) => {
            const project = { ...Cypress._.cloneDeep(raw), id: 'abc123', user: USER, updated_at: LOADED_AT };
            cy.intercept('GET', `**/api/projects/*`, (req) => {
                req.reply({ ...project, updated_at: serverUpdatedAt });
            }).as('projectFixture');
            cy.intercept('PUT', `**/api/projects/*`, (req) => {
                const updatedAt = nextUpdatedAt();
                requests.push({ method: 'PUT', url: req.url, body: req.body, repliedUpdatedAt: updatedAt });
                req.reply({ ...project, ...req.body, updated_at: updatedAt });
            }).as('updateProject');
            cy.intercept('POST', `**/api/projects/*/curation-stubs`, (req) => {
                requests.push({ method: 'POST', url: req.url, body: req.body });
                if (stubsReply?.(req)) return;
                req.reply({ updated_at: nextUpdatedAt(), removed: 0, added: 0, updated: 0, moved: 0 });
            }).as('saveStubs');
        });
    };

    const expectPutsCarryNoStubs = () => {
        cy.then(() => {
            const puts = requests.filter((request) => request.method === 'PUT');
            puts.forEach((put) => {
                expect(put.url).to.include('keep_stubs=true');
                put.body.provenance.curationMetadata.columns.forEach((column) => {
                    expect(column.stubStudies).to.have.length(0);
                });
            });
        });
    };

    const excludeFirstStudy = () => {
        cy.login('mocked').visit('/projects/abc123/curation').wait('@projectFixture');
        cy.get('tr').eq(1).click();
        cy.contains('button', 'Exclude').click();
    };

    beforeEach(() => {
        requests = [];
        serverUpdatedAt = LOADED_AT;
        saveCount = 0;

        cy.clearLocalStorage();
        cy.intercept('GET', 'https://api.appzi.io/**', { fixture: 'appzi' }).as('appziFixture');
        cy.intercept('POST', `https://www.google-analytics.com/*/**`, {}).as('googleAnalyticsFixture');
        cy.intercept('GET', `**/api/studysets/*`, { fixture: 'studyset' }).as('studysetFixture');
        cy.intercept('POST', `**/api/pipeline-study-results/?feature_display=TaskExtractor*`, {
            fixture: 'PipelineResults/TaskExtraction',
        });
        cy.intercept('POST', `**/api/pipeline-study-results/?feature_display=ParticipantDemographicsExtractor*`, {
            fixture: 'PipelineResults/ParticipantDemographicsExtraction',
        });
        cy.addToLocalStorage(`${USER}-hide-info-popup`, 'true');
        cy.addToLocalStorage('-hide-info-popup', 'true');
        cy.addToLocalStorage(`${USER}-abc123-seen-curation-focus-mode`, 'true');
    });

    it('sends a settings change as a PUT that keeps the stored stubs and carries none', () => {
        fakeServer('projects/projectCurationSimpleWithStudies');
        cy.login('mocked');
        cy.visit('/projects/abc123').wait('@projectFixture');

        cy.contains('button', 'Private').click();
        cy.wait('@updateProject').then(() => {
            expect(requests).to.have.length(1);
        });
        expectPutsCarryNoStubs();
    });

    it('sends a stub edit as one small changeset with the held updated_at, and no PUT', () => {
        fakeServer('projects/projectCurationSimpleWithStudies');
        excludeFirstStudy();

        cy.wait('@saveStubs').then(({ request }) => {
            expect(request.body.updated_at).to.equal(LOADED_AT);
            expect(request.body.update).to.have.length(1);
            expect(request.body.update[0]).to.have.all.keys('id', 'exclusionTag');
            expect(request.body.update[0].exclusionTag).to.not.equal(null);
            expect(request.body).to.not.have.any.keys('remove', 'add', 'move');
            expect(JSON.stringify(request.body).length).to.be.lessThan(5000);
            expect(requests.map((r) => r.method)).to.deep.equal(['POST']);
        });
    });

    it('saves a new import as a settings PUT, then a changeset that adds its stubs', () => {
        fakeServer('projects/projectExtractionStep');
        cy.login('mocked').visit('/projects/abc123/curation').wait('@projectFixture');

        cy.contains('button', 'Search').parent().find('button').last().click();
        cy.contains('Manually create a new study').click();
        cy.get('input[placeholder="My study name"]').type('new study');
        cy.get('input[role="combobox"]').click();
        cy.contains('li', 'Neurostore').click();
        cy.get('input[placeholder="10.1016/S0896-6273(00)80715-1"]').type('10.1000/test');
        cy.get('input[placeholder="21706013"]').type('12345678');
        cy.contains('button', 'next').click();
        cy.contains('button', /^import$/i).click();

        cy.wait('@saveStubs').then(({ request }) => {
            const methods = requests.map((r) => r.method);
            expect(methods.slice(0, methods.indexOf('POST'))).to.include('PUT');

            const lastPut = requests.filter((r) => r.method === 'PUT').pop();
            const imports = lastPut?.body.provenance.curationMetadata.imports;
            expect(imports).to.have.length(1);

            expect(request.body.add).to.have.length(1);
            expect(request.body.add[0].stub.title).to.equal('new study');
            expect(request.body.add[0].stub.importId).to.equal(imports?.[0].id);
            expect(request.body.updated_at).to.equal(lastPut?.repliedUpdatedAt);
        });
        expectPutsCarryNoStubs();
    });

    it('stops saving and says the tab is out of sync when the server refuses a changeset', () => {
        fakeServer('projects/projectCurationSimpleWithStudies', (req) => {
            req.reply({ statusCode: 409, body: { message: 'stale' } });
            return true;
        });
        excludeFirstStudy();

        cy.wait('@saveStubs');
        cy.contains('You are out of sync with the server').should('be.visible');
        cy.then(() => {
            expect(requests).to.have.length(1);
        });
    });
});
