import { act, render, renderHook, screen } from '@testing-library/react';
import { EAnalysisType, INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import AnnotationsPage from 'pages/Annotations/AnnotationsPage';
import { MemoryRouter } from 'react-router-dom';
import { useClearProjectStore, useInitProjectStore } from 'stores/projects/ProjectStore';
import { generateNewProjectData } from 'stores/projects/ProjectStore.helpers';
import { MockThemeProvider } from 'testing/helpers';
import { vi } from 'vitest';
import ExtractionPage from './ExtractionPage';

vi.mock('@auth0/auth0-react');
vi.mock('@tanstack/react-query', async () => ({
    ...(await vi.importActual('@tanstack/react-query')),
    useQueryClient: vi.fn(),
    useQuery: () => ({ data: undefined, isLoading: false, isError: false }),
}));
vi.mock('notistack');
vi.mock('hooks', () => ({
    useGetStudysetSummaryById: () => ({ data: { studies: [{ id: 's1', name: 'a study' }] } }),
    useUpdateStudyset: () => ({ mutate: vi.fn() }),
    useGetAnnotationById: () => ({ data: undefined, isLoading: false, isError: false }),
    useGetWindowHeight: () => 1000,
    useUpdateAnnotationById: () => ({ mutate: vi.fn() }),
    useUpdateAnnotationByAnnotationAndAnalysisIds: () => ({ mutate: vi.fn() }),
}));
vi.mock('./components/ExtractionTable', () => ({ default: () => <div>extraction table</div> }));
vi.mock('./components/ExtractionAdvanceButton', () => ({ default: () => null }));
vi.mock('./components/ExtractionOutOfSync', () => ({ default: () => <div>out of sync</div> }));

const loadProject = (columns: { id: string; name: string; stubStudies: never[] }[]) => {
    const { provenance } = generateNewProjectData(EAnalysisType.CBMA);
    const { result } = renderHook(() => ({ clear: useClearProjectStore(), init: useInitProjectStore() }));
    act(() => {
        result.current.clear();
        result.current.init({
            id: 'project-id',
            meta_analyses: ['ma-1'],
            neurostore_studyset_id: 'studyset-1',
            provenance: { ...provenance, curationMetadata: { ...provenance.curationMetadata, columns } },
        } as INeurosynthProjectReturn);
    });
};

const renderPage = (page: React.ReactNode) =>
    render(
        <MockThemeProvider>
            <MemoryRouter>{page}</MemoryRouter>
        </MockThemeProvider>
    );

describe('ExtractionPage', () => {
    it('shows the studies without an out of sync warning when the project has no curation', () => {
        loadProject([]);
        renderPage(<ExtractionPage />);

        expect(screen.getByText('extraction table')).toBeInTheDocument();
        expect(screen.queryByText('out of sync')).not.toBeInTheDocument();
    });

    it('warns when curation and the studyset do not match', () => {
        loadProject([
            { id: 'col-1', name: 'uncategorized', stubStudies: [] },
            { id: 'col-2', name: 'included', stubStudies: [] },
        ]);
        renderPage(<ExtractionPage />);

        expect(screen.getByText('out of sync')).toBeInTheDocument();
    });
});

describe('AnnotationsPage', () => {
    it('opens for a project that has a studyset but no annotation', () => {
        loadProject([]);
        renderPage(<AnnotationsPage />);

        expect(screen.getByText(/there are no analyses to annotate/i)).toBeInTheDocument();
    });
});
