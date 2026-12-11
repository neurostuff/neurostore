import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { LANDING_BRAIN_MAP_CONCEPTS } from 'pages/LandingPage/LandingPage.consts';
import fetchLandingBrainMap from 'pages/LandingPage/LandingBrainMap.helpers';
import { vi } from 'vitest';
import LandingBrainViewer from './LandingBrainViewer';

vi.mock('pages/LandingPage/LandingBrainMap.helpers');
vi.mock('./LandingBrainCanvas', () => ({
    default: ({ map }: { map: { fileName: string } }) => <div data-testid="brain-canvas">{map.fileName}</div>,
}));

const CONCEPT_LABELS = LANDING_BRAIN_MAP_CONCEPTS.map((concept) => concept.label);

const renderViewer = () => {
    const queryClient = new QueryClient();
    return render(
        <QueryClientProvider client={queryClient}>
            <LandingBrainViewer />
        </QueryClientProvider>
    );
};

const shownConceptLabel = () => screen.getByTestId('landing-brain-label').textContent;

describe('LandingBrainViewer', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((contextId: string) =>
            contextId === 'webgl2'
                ? ({ getExtension: () => null } as unknown as WebGL2RenderingContext)
                : null) as never);
        vi.mocked(fetchLandingBrainMap).mockImplementation(async (metaAnalysisId) => ({
            fileName: `${metaAnalysisId}.nii.gz`,
            buffer: new ArrayBuffer(8),
        }));
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it('shows a concept map labelled with its plain concept name', async () => {
        renderViewer();

        expect(await screen.findByTestId('brain-canvas')).toBeInTheDocument();
        expect(CONCEPT_LABELS).toContain(shownConceptLabel());
        expect(screen.queryByRole('link')).not.toBeInTheDocument();
    });

    it('cycles to another concept after a while', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        renderViewer();
        await screen.findByTestId('brain-canvas');
        await act(async () => {
            await vi.waitFor(() => expect(screen.getAllByRole('button', { name: /show map for/i })).toHaveLength(5));
        });
        const firstLabel = shownConceptLabel();

        await act(async () => {
            vi.advanceTimersByTime(6000);
        });

        expect(shownConceptLabel()).not.toBe(firstLabel);
        expect(CONCEPT_LABELS).toContain(shownConceptLabel());
    });

    it('shows the static brain image and fetches nothing when WebGL2 is unavailable', () => {
        vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);

        renderViewer();

        expect(screen.getByRole('img', { name: /brain/i })).toHaveAttribute('src', '/static/brain-analysis.png');
        expect(screen.queryByTestId('brain-canvas')).not.toBeInTheDocument();
        expect(fetchLandingBrainMap).not.toHaveBeenCalled();
    });

    it('shows the static brain image when every concept map fails', async () => {
        vi.mocked(fetchLandingBrainMap).mockRejectedValue(new Error('could not load'));

        renderViewer();

        expect(await screen.findByRole('img', { name: /brain/i })).toHaveAttribute('src', '/static/brain-analysis.png');
        expect(screen.queryByTestId('brain-canvas')).not.toBeInTheDocument();
    });

    it('disables the arrows until a map has loaded', async () => {
        vi.mocked(fetchLandingBrainMap).mockReturnValue(new Promise(() => {}));
        renderViewer();

        const previous = screen.getByRole('button', { name: /previous brain map/i });
        const next = screen.getByRole('button', { name: /next brain map/i });
        expect(previous).toBeDisabled();
        expect(next).toBeDisabled();
        expect(screen.getByText(/loading map/i)).toBeInTheDocument();
    });

    it('releases the WebGL context it creates to check for WebGL2 support', () => {
        const loseContext = vi.fn();
        vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementation(((contextId: string) =>
            contextId === 'webgl2'
                ? ({
                      getExtension: (name: string) => (name === 'WEBGL_lose_context' ? { loseContext } : null),
                  } as unknown as WebGL2RenderingContext)
                : null) as never);

        renderViewer();

        expect(loseContext).toHaveBeenCalledTimes(1);
    });
});
