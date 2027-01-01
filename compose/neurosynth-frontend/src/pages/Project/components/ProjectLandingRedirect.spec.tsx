import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { useProjectHasSkippedCuration, useProjectId } from 'stores/projects/ProjectStore';
import { Mock, vi } from 'vitest';
import ProjectLandingRedirect from './ProjectLandingRedirect';

vi.mock('stores/projects/ProjectStore');

const Location = () => <div data-testid="location">{useLocation().pathname}</div>;

const landOn = (projectId: string) =>
    render(
        <MemoryRouter initialEntries={[`/projects/${projectId}`]}>
            <Routes>
                <Route path="/projects/:projectId">
                    <Route index element={<ProjectLandingRedirect />} />
                    <Route path="*" element={null} />
                </Route>
            </Routes>
            <Location />
        </MemoryRouter>
    );

describe('ProjectLandingRedirect', () => {
    beforeEach(() => {
        (useProjectId as Mock).mockReturnValue('skipped-project');
        (useProjectHasSkippedCuration as Mock).mockReturnValue(true);
    });

    it('goes to the meta-analyses of a project that skipped curation', () => {
        landOn('skipped-project');

        expect(screen.getByTestId('location')).toHaveTextContent('/projects/skipped-project/meta-analyses');
    });

    it('waits while the store still holds the previous project', () => {
        landOn('next-project');

        expect(screen.getByTestId('location')).toHaveTextContent(/^\/projects\/next-project$/);
    });
});
