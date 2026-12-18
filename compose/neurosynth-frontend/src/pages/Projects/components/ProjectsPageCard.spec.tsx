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
});
