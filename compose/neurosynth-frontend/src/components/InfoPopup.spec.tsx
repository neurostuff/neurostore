import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { useProjectSynthesizerReview } from 'stores/projects/ProjectStore';
import { Mock } from 'vitest';
import InfoPopup from './InfoPopup';

vi.mock('@auth0/auth0-react');
vi.mock('stores/projects/ProjectStore');
vi.mock('components/Dialogs/BaseDialog');

const renderOnCuration = () =>
    render(
        <MemoryRouter initialEntries={['/projects/abc/curation']}>
            <Routes>
                <Route path="/projects/:projectId/curation" element={<InfoPopup />} />
            </Routes>
        </MemoryRouter>
    );

describe('InfoPopup', () => {
    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        (useProjectSynthesizerReview as Mock).mockReturnValue(undefined);
    });

    it('explains the extracted information on a project made in Compose', () => {
        renderOnCuration();
        expect(screen.getByTestId('mock-dialog-title')).toHaveTextContent('Screening your studies');
        expect(screen.getByRole('link', { name: 'Try Synthesizer' })).toHaveAttribute('href', '/synthesizer');
        expect(screen.queryByText(/AI Assisted Curation/)).not.toBeInTheDocument();
    });

    it("explains reviewing Synthesizer's decisions on a pushed project, linking its Review tab", () => {
        (useProjectSynthesizerReview as Mock).mockReturnValue({ funnel: {} });
        renderOnCuration();
        expect(screen.getByTestId('mock-dialog-title')).toHaveTextContent("Reviewing Synthesizer's decisions");
        expect(screen.getByRole('link', { name: 'Review tab' })).toHaveAttribute('href', '/projects/abc/review');
    });

    it('stays closed for the session once closed', async () => {
        const { unmount } = renderOnCuration();
        await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(screen.queryByTestId('mock-base-dialog')).not.toBeInTheDocument();
        unmount();
        renderOnCuration();
        expect(screen.queryByTestId('mock-base-dialog')).not.toBeInTheDocument();
    });

    it('still shows the Synthesizer note to someone who hid the Compose one', async () => {
        renderOnCuration();
        await userEvent.click(screen.getByRole('checkbox'));
        await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
        sessionStorage.clear(); // a new browser session
        const { unmount } = renderOnCuration();
        expect(screen.queryByTestId('mock-base-dialog')).not.toBeInTheDocument();
        unmount();
        (useProjectSynthesizerReview as Mock).mockReturnValue({ funnel: {} });
        renderOnCuration();
        expect(screen.getByTestId('mock-dialog-title')).toHaveTextContent("Reviewing Synthesizer's decisions");
    });
});
