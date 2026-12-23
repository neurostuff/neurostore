import { useAuth0 } from '@auth0/auth0-react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import API from 'api/api.config';
import useGetProjectById from 'hooks/projects/useGetProjectById';
import useGetStudysetNonNestedById from 'hooks/studysets/useGetStudysetNonNestedById';
import { SnackbarProvider } from 'notistack';
import { Link, MemoryRouter, useLocation } from 'react-router-dom';
import { generateNewProjectData } from 'stores/projects/ProjectStore.helpers';
import { EAnalysisType } from 'hooks/projects/Project.types';
import { EExtractionStatus } from 'pages/Extraction/Extraction.types';
import { MockThemeProvider } from 'testing/helpers';
import { Mock, vi } from 'vitest';
import BaseNavigation from './BaseNavigation';

const updateProject = vi.hoisted(() => vi.fn());

vi.mock('@auth0/auth0-react');
vi.mock('hooks/projects/useGetProjectById', () => ({ default: vi.fn() }));
vi.mock('hooks/projects/useUpdateProject', () => ({
    default: () => ({ mutate: updateProject, isPending: false, isError: false }),
}));
vi.mock('hooks/studysets/useGetStudysetNonNestedById', () => ({ default: vi.fn() }));
vi.mock('hooks/annotations/useGetAnnotationById', () => ({ default: () => ({ isLoading: false, isError: false }) }));
vi.mock('hooks/metaAnalyses/useGetMetaAnalysesByIds', () => ({
    default: (ids: string[]) => ({ data: ids.map((id) => ({ id })), isLoading: false, isError: false }),
}));
vi.mock('pages/Project/components/ProjectViewMetaAnalysis', () => ({
    default: ({ id }: { id: string }) => <div>meta-analysis {id}</div>,
}));
vi.mock('pages/MetaAnalysis/components/CreateMetaAnalysisSpecificationDialogBase', () => ({ default: () => null }));
vi.mock('pages/Curation/CurationPage', () => ({ default: () => <div>curation page</div> }));
vi.mock('pages/CurationImport/CurationSearchPage', () => ({ default: () => <div>curation search page</div> }));
vi.mock('pages/Extraction/ExtractionPage', () => ({ default: () => <div>extraction page</div> }));
vi.mock('pages/Annotations/AnnotationsPage', () => ({ default: () => <div>annotations page</div> }));
vi.mock('pages/Study/EditStudyPage', () => ({ default: () => <div>edit study page</div> }));
vi.mock('pages/Study/ProjectStudyPage', () => ({ default: () => <div>study page</div> }));

const OWNER = 'owner';
const emptyProvenance = generateNewProjectData(EAnalysisType.CBMA).provenance;
const curatedProvenance = {
    ...emptyProvenance,
    curationMetadata: {
        ...emptyProvenance.curationMetadata,
        columns: [
            { id: 'col-1', name: 'uncategorized', stubStudies: [] },
            { id: 'col-2', name: 'included', stubStudies: [] },
        ],
    },
};

const Location = () => <div data-testid="location">{useLocation().pathname}</div>;

let projectCount = 0;
let projectId = '';

const makeProject = (project: object) => ({
    id: `project-${++projectCount}`,
    name: 'my project',
    user: OWNER,
    public: true,
    meta_analyses: [],
    ...project,
});

const serve = (...projects: { id: string }[]) =>
    (useGetProjectById as Mock).mockImplementation((id: string) => ({
        data: projects.find((project) => project.id === id),
        isLoading: false,
        isError: false,
    }));

const visit = (path: string, project: object, viewer = OWNER) => {
    const data = makeProject(project);
    projectId = data.id;
    serve(data);
    renderAt(`/projects/${projectId}${path}`, viewer);
};

const renderAt = (url: string, viewer = OWNER, links: string[] = []) => {
    (useAuth0 as Mock).mockReturnValue({ isAuthenticated: true, isLoading: false, user: { sub: viewer } });

    render(
        <MockThemeProvider>
            <QueryClientProvider client={new QueryClient()}>
                <SnackbarProvider>
                    <MemoryRouter initialEntries={[url]}>
                        <BaseNavigation />
                        <Location />
                        {links.map((link) => (
                            <Link key={link} to={link}>
                                go to {link}
                            </Link>
                        ))}
                    </MemoryRouter>
                </SnackbarProvider>
            </QueryClientProvider>
        </MockThemeProvider>
    );
};

const expectPath = (path: string) =>
    expect(screen.getByTestId('location')).toHaveTextContent(new RegExp(`^/projects/${projectId}${path}$`));

const CURATION_NOTE = 'This project was created without curation, so curation is not available.';
const NOTE = /created without curation, so curation and extraction are not available/i;

const expectInCurationStep = (note: HTMLElement) => {
    expect(screen.getByText('Search & Curate')).toAppearBefore(note);
    expect(note).toAppearBefore(screen.getByText('Extract & Annotate'));
};

describe('BaseNavigation project routes', () => {
    beforeEach(() => {
        updateProject.mockClear();
        vi.spyOn(API.NeurosynthServices.ProjectsService, 'projectsIdGet').mockReturnValue(new Promise(() => {}));
        (useGetStudysetNonNestedById as Mock).mockReturnValue({ data: undefined, isLoading: false, isError: false });
    });

    describe('a project that skipped curation', () => {
        it('lands on its meta-analyses', () => {
            visit('', { provenance: null, meta_analyses: ['ma-1'] });

            expectPath('/meta-analyses');
            expect(screen.getByText('meta-analysis ma-1')).toBeInTheDocument();
        });

        it('lands on its meta-analyses when they are objects', () => {
            visit('', { provenance: emptyProvenance, meta_analyses: [{ id: 'ma-1' }] });

            expectPath('/meta-analyses');
            expect(screen.getByText('meta-analysis ma-1')).toBeInTheDocument();
        });

        it('lets the user move between the project and meta-analyses tabs', async () => {
            visit('', { provenance: null, meta_analyses: ['ma-1'] });

            await userEvent.click(screen.getByRole('tab', { name: 'Project' }));
            expectPath('/project');
            expect(screen.getByText('Danger zone')).toBeInTheDocument();

            await userEvent.click(screen.getByRole('tab', { name: 'Meta-Analyses' }));
            expectPath('/meta-analyses');
        });

        it('says why curation and extraction are not available when there is no studyset', () => {
            visit('/project', { provenance: null, meta_analyses: ['ma-1'] });

            expectInCurationStep(screen.getByText(NOTE));
            expect(screen.queryByRole('button', { name: /get started|curation|extraction/i })).not.toBeInTheDocument();
        });

        it('opens the meta-analyses from the last step without saving the project', async () => {
            visit('/project', { provenance: null, meta_analyses: ['ma-1'] });

            await userEvent.click(screen.getByRole('button', { name: 'View meta-analyses' }));

            expectPath('/meta-analyses');
            expect(screen.getByLabelText('Up to date')).toBeInTheDocument();
            expect(screen.queryByLabelText('Unsaved changes')).not.toBeInTheDocument();
        });

        it.each([
            '/curation',
            '/curation/search',
            '/extraction',
            '/extraction/annotations',
            '/extraction/studies/study-1',
            '/extraction/studies/study-1/edit',
        ])('sends %s to the project page when there is no studyset', async (path) => {
            visit(path, { provenance: null, meta_analyses: ['ma-1'] });

            expect(await screen.findByText('Danger zone')).toBeInTheDocument();
            expectPath('/project');
        });

        it('keeps the last step disabled for someone who cannot edit the project', () => {
            visit('/project', { provenance: null, meta_analyses: ['ma-1'] }, 'someone-else');

            expect(screen.getByRole('button', { name: 'View meta-analyses' })).toBeDisabled();
            expect(screen.getByRole('tab', { name: 'Meta-Analyses' })).toBeInTheDocument();
        });
    });

    describe('a project that skipped curation but has a studyset', () => {
        const project = {
            provenance: null,
            meta_analyses: ['ma-1'],
            neurostore_studyset_id: 'studyset-1',
            neurostore_annotation_id: 'annotation-1',
        };

        beforeEach(() => {
            (useGetStudysetNonNestedById as Mock).mockReturnValue({ data: { studies: ['s1', 's2'] } });
        });

        it('shows the extraction step and only says curation is not available', () => {
            visit('/project', project);

            expectInCurationStep(screen.getByText(CURATION_NOTE));
            expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
            expect(screen.getByText('studyset-1')).toBeInTheDocument();
            expect(screen.getByText('annotation-1')).toBeInTheDocument();
            expect(screen.getByText('2 unreviewed')).toBeInTheDocument();
            expect(screen.queryByText(/completed your study curation/i)).not.toBeInTheDocument();
            expect(screen.queryByRole('button', { name: /get started/i })).not.toBeInTheDocument();
        });

        it.each([
            ['there is no annotation', { ...project, neurostore_annotation_id: null }, ['s1']],
            ['the studyset is empty', project, []],
        ])('never offers to start extraction when %s', (_, projectWithGap, studies) => {
            (useGetStudysetNonNestedById as Mock).mockReturnValue({ data: { studies } });
            visit('/project', projectWithGap);

            expect(screen.getByRole('button', { name: 'continue editing' })).toBeInTheDocument();
            expect(screen.queryByRole('button', { name: /get started/i })).not.toBeInTheDocument();
        });

        it('keeps curation blocked after all studies are marked as complete', async () => {
            visit('/project', project);

            await userEvent.click(screen.getByRole('button', { name: 'Mark all as complete' }));
            await userEvent.click(
                within(screen.getByRole('dialog')).getByRole('button', { name: 'Mark all as complete' })
            );

            expect(await screen.findByText('2 completed')).toBeInTheDocument();
            expect(screen.getByText(CURATION_NOTE)).toBeInTheDocument();
            expect(screen.queryByRole('button', { name: /get started/i })).not.toBeInTheDocument();
        });

        it('only lets someone who cannot edit the project view extraction', () => {
            visit('/project', project, 'someone-else');

            expect(screen.getByRole('button', { name: 'view extraction' })).toBeEnabled();
            expect(screen.getByRole('button', { name: 'Mark all as complete' })).toBeDisabled();
        });

        it.each([
            ['/extraction', 'extraction page'],
            ['/extraction/annotations', 'annotations page'],
            ['/extraction/studies/study-1', 'study page'],
            ['/extraction/studies/study-1/edit', 'edit study page'],
        ])('can open %s', async (path, text) => {
            visit(path, project);

            expect(await screen.findByText(text)).toBeInTheDocument();
        });

        it.each(['/curation', '/curation/search'])('sends %s to the project page', async (path) => {
            visit(path, project);

            expect(await screen.findByText('Danger zone')).toBeInTheDocument();
            expectPath('/project');
            expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
        });
    });

    describe('a project with curation', () => {
        it('lands on the project page and shows the meta-analyses tab when it has meta-analyses', () => {
            visit('', { provenance: curatedProvenance, meta_analyses: ['ma-1'] });

            expectPath('/project');
            expect(screen.getByRole('tab', { name: 'Meta-Analyses' })).toBeInTheDocument();
            expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
        });

        it('saves the edit flag when the user moves on to meta-analyses it already has', async () => {
            (useGetStudysetNonNestedById as Mock).mockReturnValue({ data: { studies: ['s1'] } });
            visit('/project', {
                meta_analyses: ['ma-1'],
                provenance: {
                    ...curatedProvenance,
                    extractionMetadata: {
                        studysetId: 'studyset',
                        annotationId: 'annotation',
                        studyStatusList: [{ id: 's1', status: EExtractionStatus.COMPLETED }],
                    },
                },
            });

            await userEvent.click(screen.getByRole('button', { name: 'View meta-analyses' }));

            expectPath('/meta-analyses');
            expect(screen.getByLabelText('Unsaved changes')).toBeInTheDocument();
        });

        it('can open its meta-analyses when the edit flag was never set', () => {
            visit('/meta-analyses', { provenance: curatedProvenance, meta_analyses: ['ma-1'] });

            expectPath('/meta-analyses');
        });

        it.each([
            ['/curation', 'curation page'],
            ['/extraction', 'extraction page'],
        ])('can open %s', async (path, text) => {
            visit(path, { provenance: curatedProvenance, meta_analyses: ['ma-1'] });

            expect(await screen.findByText(text)).toBeInTheDocument();
        });
    });

    describe('a project opened after one that skipped curation', () => {
        const visitAfterSkipped = async (path: string) => {
            const skipped = makeProject({ provenance: null, meta_analyses: ['ma-1'] });
            const curated = makeProject({ provenance: curatedProvenance, meta_analyses: ['ma-2'] });
            projectId = curated.id;
            serve(skipped, curated);
            const url = `/projects/${curated.id}${path}`;
            renderAt(`/projects/${skipped.id}`, OWNER, [url]);
            await userEvent.click(screen.getByRole('link', { name: `go to ${url}` }));
        };

        it('can open curation', async () => {
            await visitAfterSkipped('/curation');

            expect(await screen.findByText('curation page')).toBeInTheDocument();
            expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
        });

        it('lands on the project page', async () => {
            await visitAfterSkipped('');

            expectPath('/project');
        });
    });

    it('opens the meta-analyses of a project that got its first one since it was last opened', async () => {
        const actual = await vi.importActual<typeof import('hooks/projects/useGetProjectById')>(
            'hooks/projects/useGetProjectById'
        );
        (useGetProjectById as Mock).mockImplementation(actual.default);
        const project = makeProject({ provenance: null });
        projectId = project.id;
        const getProject = vi
            .spyOn(API.NeurosynthServices.ProjectsService, 'projectsIdGet')
            .mockClear()
            .mockResolvedValue({ data: project } as never);
        const url = `/projects/${projectId}/meta-analyses`;
        renderAt(`/projects/${projectId}/project`, OWNER, ['/help', url]);
        expect(await screen.findByText('Danger zone')).toBeInTheDocument();

        await userEvent.click(screen.getByRole('link', { name: 'go to /help' }));
        await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
        getProject.mockResolvedValue({ data: { ...project, meta_analyses: ['ma-1'] } } as never);
        await userEvent.click(screen.getByRole('link', { name: `go to ${url}` }));

        expect(await screen.findByText('meta-analysis ma-1')).toBeInTheDocument();
        expectPath('/meta-analyses');
    });

    describe('a project with no curation and no meta-analyses', () => {
        it('lands on the project page with the usual ways to start', () => {
            visit('', { provenance: null });

            expectPath('/project');
            expect(screen.queryByRole('tab', { name: 'Meta-Analyses' })).not.toBeInTheDocument();
            expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
            expect(screen.getByRole('button', { name: 'extraction: get started' })).toBeDisabled();
            expect(screen.getByRole('button', { name: 'curation: get started' })).toBeEnabled();
        });

        it('cannot open the meta-analyses page', () => {
            visit('/meta-analyses', { provenance: null });

            expectPath('/project');
        });
    });
});
