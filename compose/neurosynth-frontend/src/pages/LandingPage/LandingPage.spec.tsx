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

    it('names the product neurosynth in the page title and meta tags', () => {
        render(<LandingPage />);

        expect(document.title).toBe('Neurosynth | Neuroimaging Meta-Analysis Platform');
        expect(document.head.querySelector('meta[property="og:site_name"]')).toHaveAttribute('content', 'Neurosynth');
        expect(document.head.querySelector('meta[property="og:image:alt"]')).toHaveAttribute(
            'content',
            'Neurosynth brain visualization'
        );
    });

    it('names the site and app neurosynth in the structured data', () => {
        const { container } = render(<LandingPage />);

        const graph = JSON.parse(container.querySelector('script[type="application/ld+json"]')?.innerHTML || '{}')[
            '@graph'
        ];
        expect(graph.find((node: { '@type': string }) => node['@type'] === 'WebSite').name).toBe('Neurosynth');
        expect(graph.find((node: { '@type': string }) => node['@type'] === 'SoftwareApplication').name).toBe(
            'Neurosynth'
        );
    });
});
