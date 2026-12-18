import { vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { MockThemeProvider } from 'testing/helpers';
import { INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import ProjectsPageCard from './ProjectsPageCard';

vi.mock('hooks', () => ({
    useGetStudysetNonNestedById: () => ({ data: undefined }),
}));

vi.mock('hooks/metaAnalyses/useGetMetaAnalysesByIds', () => ({
    default: () => ({ data: [] }),
}));

vi.mock('./ProjectsPageCardSummaryMetaAnalyses', () => ({
    default: () => <div data-testid="meta-analyses-summary" />,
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

    it('shows a project made from a studyset, with no curation, at its meta-analyses with curation skipped', () => {
        renderCard({
            meta_analyses: ['meta-analysis-1'],
            provenance: {
                curationMetadata: { columns: [] },
                extractionMetadata: { studysetId: 'studyset-1', studyStatusList: [] },
                metaAnalysisMetadata: { canEditMetaAnalyses: true },
            } as unknown as INeurosynthProjectReturn['provenance'],
        });

        expect(screen.queryByText(/has not been initialized/i)).not.toBeInTheDocument();
        expect(screen.getByTestId('meta-analyses-summary')).toBeInTheDocument();
        expect(screen.getByText('Skipped')).toBeInTheDocument();
        expect(screen.getByText('Curation').closest('.MuiStepLabel-label')).not.toHaveClass('Mui-completed');
        expect(screen.getByText('Extraction').closest('.MuiStepLabel-label')).toHaveClass('Mui-completed');
    });
});
