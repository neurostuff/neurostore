import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import MetaAnalysesPage from './MetaAnalysesPage';

vi.mock('react-router-dom');
vi.mock('hooks', () => ({
    useGetMetaAnalysesPublic: () => ({
        isLoading: false,
        isError: false,
        data: [{ id: 'ma1', name: 'Fear meta-analysis', description: 'About fear', username: null }],
    }),
}));
vi.mock('../../../seo/hooks', () => ({
    usePageMetadata: vi.fn(),
    usePrerenderReady: vi.fn(),
}));

describe('MetaAnalysesPage', () => {
    it('names Neurosynth as the owner when a meta-analysis has no username', () => {
        render(<MetaAnalysesPage />);

        const row = screen.getByText('Fear meta-analysis').closest('tr');
        expect(row).toHaveTextContent('Neurosynth');
        expect(row).not.toHaveTextContent('Neurosynth-Compose');
    });
});
