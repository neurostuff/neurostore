import { useAuth0 } from '@auth0/auth0-react';
import { render, screen } from '@testing-library/react';
import { useNavigate } from 'react-router-dom';
import { vi } from 'vitest';
import LandingPage from './LandingPage';

vi.mock('@auth0/auth0-react');
vi.mock('react-router-dom');
vi.mock('pages/LandingPage/components/LandingHero', () => ({
    default: () => <div data-testid="landing-hero" />,
}));
vi.mock('pages/LandingPage/components/LandingPageSections', () => ({
    default: () => <div data-testid="landing-sections" />,
}));

describe('LandingPage', () => {
    it('shows the hero above the landing page sections', () => {
        render(<LandingPage />);

        const hero = screen.getByTestId('landing-hero');
        const sections = screen.getByTestId('landing-sections');
        expect(hero.compareDocumentPosition(sections) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('keeps a signed-in user on the landing page', () => {
        vi.mocked(useAuth0).mockReturnValue({ ...vi.mocked(useAuth0)(), isAuthenticated: true });

        render(<LandingPage />);

        expect(screen.getByTestId('landing-hero')).toBeInTheDocument();
        expect(useNavigate()).not.toHaveBeenCalled();
    });
});
