import { render, screen } from '@testing-library/react';
import { MockThemeProvider } from 'testing/helpers';
import ProjectsPageEmptyState from './ProjectsPageEmptyState';

// Render within the app theme so the component resolves palette tokens (e.g. muted.main)
// the same way it does in production.
const renderEmptyState = () =>
    render(
        <MockThemeProvider>
            <ProjectsPageEmptyState />
        </MockThemeProvider>
    );

describe('ProjectsPageEmptyState', () => {
    it('should render', () => {
        renderEmptyState();
    });

    it('should show the empty-state heading', () => {
        renderEmptyState();
        expect(screen.getByText('No projects yet')).toBeInTheDocument();
    });

    it('should show supporting guidance text', () => {
        renderEmptyState();
        expect(screen.getByText(/create your first project/i)).toBeInTheDocument();
    });

    it('leaves the new project button to the page header', () => {
        renderEmptyState();
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });
});
