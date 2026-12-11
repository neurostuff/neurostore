import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import ProjectsPage from './ProjectsPage';

vi.mock('@auth0/auth0-react');
vi.mock('pages/Projects/hooks/useSearchProjects', () => ({
    default: () => ({
        handlePageChange: vi.fn(),
        handleRowsPerPageChange: vi.fn(),
        handleSearch: vi.fn(),
        isError: false,
        isLoading: false,
        projectsResponse: { metadata: { total_count: 1 }, results: [{ id: 'p1', name: 'Working memory review' }] },
        pageSize: 10,
        pageOfResults: 1,
    }),
}));
vi.mock('components/Search/ProjectsSearchContainer', () => ({
    default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('./components/ProjectsPageCard', () => ({
    default: ({ name }: { name: string }) => <div>{name}</div>,
}));
vi.mock('components/Buttons/CreateProjectButton', () => ({
    default: () => <button type="button">NEW PROJECT</button>,
}));

describe('ProjectsPage', () => {
    it('offers a new project button beside the title', () => {
        render(<ProjectsPage />);

        const heading = screen.getByRole('heading', { name: 'My Projects' });
        expect(heading.parentElement).toContainElement(screen.getByRole('button', { name: 'NEW PROJECT' }));
        expect(screen.getByText('Working memory review')).toBeInTheDocument();
    });
});
