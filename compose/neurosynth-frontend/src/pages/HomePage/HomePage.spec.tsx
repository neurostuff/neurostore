import { useAuth0 } from '@auth0/auth0-react';
import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import HomePage from './HomePage';

vi.mock('@auth0/auth0-react');
vi.mock('pages/LandingPage/LandingPage', () => ({
    default: () => <div data-testid="landing-page" />,
}));
vi.mock('pages/PersonalHub/PersonalHub', () => ({
    default: () => <div data-testid="personal-hub" />,
}));

const setAuthState = (isAuthenticated: boolean, isLoading: boolean) => {
    vi.mocked(useAuth0).mockReturnValue({ ...vi.mocked(useAuth0)(), isAuthenticated, isLoading });
};

describe('HomePage', () => {
    it('shows the personal hub to a signed-in user', () => {
        setAuthState(true, false);

        render(<HomePage />);

        expect(screen.getByTestId('personal-hub')).toBeInTheDocument();
        expect(screen.queryByTestId('landing-page')).not.toBeInTheDocument();
    });

    it('shows the landing page to a signed-out visitor', () => {
        setAuthState(false, false);

        render(<HomePage />);

        expect(screen.getByTestId('landing-page')).toBeInTheDocument();
        expect(screen.queryByTestId('personal-hub')).not.toBeInTheDocument();
    });

    it('shows the landing page while the sign-in state is loading', () => {
        setAuthState(false, true);

        render(<HomePage />);

        expect(screen.getByTestId('landing-page')).toBeInTheDocument();
        expect(screen.queryByTestId('personal-hub')).not.toBeInTheDocument();
    });
});
