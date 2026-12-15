import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { useProjectId, useProjectSynthesizerReview } from 'stores/projects/ProjectStore';
import { Mock } from 'vitest';
import ProjectIndexRedirect from './ProjectIndexRedirect';

vi.mock('stores/projects/ProjectStore');

const renderAt = () =>
    render(
        <MemoryRouter initialEntries={['/projects/p1']}>
            <Routes>
                <Route path="/projects/:projectId">
                    <Route index element={<ProjectIndexRedirect />} />
                    <Route path="project" element={<div>PROJECT TAB</div>} />
                    <Route path="review" element={<div>REVIEW TAB</div>} />
                </Route>
            </Routes>
        </MemoryRouter>
    );

describe('ProjectIndexRedirect', () => {
    it('opens a project with a review on its Review tab', () => {
        (useProjectId as Mock).mockReturnValue('p1');
        (useProjectSynthesizerReview as Mock).mockReturnValue({ schema: 1 });
        renderAt();
        expect(screen.getByText('REVIEW TAB')).toBeInTheDocument();
    });

    it('opens any other project on the project tab', () => {
        (useProjectId as Mock).mockReturnValue('p1');
        (useProjectSynthesizerReview as Mock).mockReturnValue(undefined);
        renderAt();
        expect(screen.getByText('PROJECT TAB')).toBeInTheDocument();
    });

    it('waits until the project is loaded before choosing', () => {
        (useProjectId as Mock).mockReturnValue('another');
        (useProjectSynthesizerReview as Mock).mockReturnValue(undefined);
        renderAt();
        expect(screen.queryByText('PROJECT TAB')).not.toBeInTheDocument();
        expect(screen.queryByText('REVIEW TAB')).not.toBeInTheDocument();
    });
});
