import { ErrorBoundary } from '@sentry/react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import NavigationErrorFallback from './NavigationErrorFallback';

const BrokenPage = () => {
    throw new Error('broken page');
};

describe('NavigationErrorFallback', () => {
    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    const App = () => {
        useLocation();
        return (
            <>
                <Link to="/working">go to working page</Link>
                <ErrorBoundary fallback={NavigationErrorFallback}>
                    <Routes>
                        <Route path="/broken" element={<BrokenPage />} />
                        <Route path="/working" element={<div>working page</div>} />
                    </Routes>
                </ErrorBoundary>
            </>
        );
    };

    function renderBrokenPage() {
        render(
            <MemoryRouter initialEntries={['/broken']}>
                <App />
            </MemoryRouter>
        );
    }

    it('shows the error with a link to the home page', () => {
        renderBrokenPage();

        expect(screen.getByText(/There was an error/)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Click here' })).toHaveAttribute('href', '/');
    });

    it('goes away when the user navigates and the app around it re-renders', async () => {
        renderBrokenPage();

        await userEvent.click(screen.getByText('go to working page'));

        expect(screen.getByText('working page')).toBeInTheDocument();
        expect(screen.queryByText(/There was an error/)).not.toBeInTheDocument();
    });
});
