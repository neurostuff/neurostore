import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import LandingPageSections from './LandingPageSections';

vi.mock('hooks/useCitationCopy', () => ({ useCitationCopy: () => ({ copyCitations: vi.fn() }) }));

describe('LandingPageSections', () => {
    it('credits the sponsors of neurosynth', () => {
        render(<LandingPageSections />);

        expect(screen.getByText('Neurosynth is supported by the following organizations:')).toBeInTheDocument();
    });

    it('leaves out the platform comparison chart', () => {
        render(<LandingPageSections />);

        expect(screen.queryByText(/platform comparison/i)).not.toBeInTheDocument();
        expect(screen.queryByRole('table')).not.toBeInTheDocument();
    });
});
