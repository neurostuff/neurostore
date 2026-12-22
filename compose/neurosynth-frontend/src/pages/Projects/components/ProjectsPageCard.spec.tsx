import { vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { MockThemeProvider } from 'testing/helpers';
import { INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import ProjectsPageCard from './ProjectsPageCard';

vi.mock('hooks', () => ({
    useGetStudysetNonNestedById: (studysetId?: string) => ({
        data: studysetId ? { studies: ['s1', 's2'] } : undefined,
    }),
    useGetMetaAnalysesByIds: () => ({ data: [] }),
}));

vi.mock('./ProjectsPageCardSummaryMetaAnalyses', () => ({
    default: ({ metaAnalysisIds }: { metaAnalysisIds: string[] }) => (
        <div data-testid="meta-analyses-summary">{metaAnalysisIds.join(',')}</div>
    ),
}));

const renderCard = (props: Partial<INeurosynthProjectReturn>) =>
    render(
        <MockThemeProvider>
            <MemoryRouter>
                <ProjectsPageCard
                    {...({ id: 'project-id', name: 'my project', ...props } as INeurosynthProjectReturn)}
                />
            </MemoryRouter>
        </MockThemeProvider>
    );

describe('ProjectsPageCard', () => {
    it('should render when provenance is null', () => {
        renderCard({ provenance: null as unknown as INeurosynthProjectReturn['provenance'] });
        expect(screen.getByText('my project')).toBeInTheDocument();
        expect(screen.getByText(/has not been initialized/i)).toBeInTheDocument();
    });

    it('should render when extractionMetadata is null', () => {
        renderCard({
            provenance: {
                extractionMetadata: null,
            } as unknown as INeurosynthProjectReturn['provenance'],
        });
        expect(screen.getByText('my project')).toBeInTheDocument();
    });

    describe('a project that skipped curation', () => {
        it.each([
            ['ids', ['ma-1', 'ma-2']],
            ['objects', [{ id: 'ma-1' }, { id: 'ma-2' }]],
        ])('shows and links to its meta-analyses when they are %s', (_, meta_analyses) => {
            renderCard({ provenance: null, meta_analyses } as unknown as Partial<INeurosynthProjectReturn>);

            expect(screen.getByRole('link', { name: 'my project' })).toHaveAttribute(
                'href',
                '/projects/project-id/meta-analyses'
            );
            expect(screen.getByTestId('meta-analyses-summary')).toHaveTextContent('ma-1,ma-2');
            expect(screen.queryByText(/has not been initialized/i)).not.toBeInTheDocument();
        });

        it('says curation and extraction are not available when there is no studyset', () => {
            renderCard({ provenance: null, meta_analyses: ['ma-1'] } as unknown as Partial<INeurosynthProjectReturn>);

            expect(screen.getAllByText('Not available')).toHaveLength(2);
        });

        it.each([
            [[], '0/2 studies complete'],
            [
                [
                    { id: 's1', status: 'completed' },
                    { id: 's2', status: 'savedforlater' },
                ],
                '1/2 studies complete',
            ],
        ])('shows extraction progress when there is a studyset', (studyStatusList, progress) => {
            renderCard({
                provenance: { extractionMetadata: { studyStatusList } },
                neurostore_studyset_id: 'studyset-1',
                meta_analyses: ['ma-1'],
            } as unknown as Partial<INeurosynthProjectReturn>);

            expect(screen.getByText(progress)).toBeInTheDocument();
            expect(screen.getAllByText('Not available')).toHaveLength(1);
            expect(screen.getByTestId('meta-analyses-summary')).toHaveTextContent('ma-1');
        });
    });

    it('keeps linking to the project page while curation is in progress', () => {
        renderCard({
            meta_analyses: ['ma-1'],
            provenance: {
                curationMetadata: {
                    columns: [
                        { id: 'col-1', name: 'uncategorized', stubStudies: [] },
                        { id: 'col-2', name: 'included', stubStudies: [] },
                    ],
                },
            } as unknown as INeurosynthProjectReturn['provenance'],
        });

        expect(screen.getByRole('link', { name: 'my project' })).toHaveAttribute('href', '/projects/project-id');
        expect(screen.queryByText('Not available')).not.toBeInTheDocument();
        expect(screen.queryByTestId('meta-analyses-summary')).not.toBeInTheDocument();
    });

    it('links to the project page when there is no curation and no meta-analyses', () => {
        renderCard({ provenance: null, meta_analyses: null } as unknown as Partial<INeurosynthProjectReturn>);

        expect(screen.getByRole('link', { name: 'my project' })).toHaveAttribute('href', '/projects/project-id');
        expect(screen.getByText(/has not been initialized/i)).toBeInTheDocument();
    });
});
