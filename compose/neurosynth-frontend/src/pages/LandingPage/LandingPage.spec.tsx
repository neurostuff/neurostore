import { render, screen } from '@testing-library/react';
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
});
