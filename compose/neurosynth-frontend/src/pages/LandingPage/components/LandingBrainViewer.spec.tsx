import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LANDING_BRAIN_MAP_CONCEPTS } from 'pages/LandingPage/LandingPage.consts';
import fetchLandingBrainMap from 'pages/LandingPage/LandingBrainMap.helpers';
import { vi } from 'vitest';
import LandingBrainViewer from './LandingBrainViewer';

vi.mock('pages/LandingPage/LandingBrainMap.helpers');
const canvasFailures = vi.hoisted(() => ({ failFirstShown: false, failAll: false, failed: [] as string[] }));

vi.mock('./LandingBrainCanvas', async () => {
    const { useEffect } = await import('react');
    const FakeLandingBrainCanvas = ({
        map,
        onError,
        spin,
    }: {
        map: { fileName: string };
        onError: () => void;
        spin: boolean;
    }) => {
        useEffect(() => {
            if (canvasFailures.failed.includes(map.fileName)) return;
            const failsFirst = canvasFailures.failFirstShown && canvasFailures.failed.length === 0;
            if (!canvasFailures.failAll && !failsFirst) return;
            canvasFailures.failed.push(map.fileName);
            onError();
        }, [map.fileName, onError]);
        return (
            <div data-testid="brain-canvas" data-spin={String(spin)}>
                {map.fileName}
            </div>
        );
    };
    return { default: FakeLandingBrainCanvas };
});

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

const dots = () => screen.queryAllByRole('button', { name: /show map for/i });

const deferFetches = () => {
    const pending: Array<() => void> = [];
    vi.mocked(fetchLandingBrainMap).mockImplementation(
        (metaAnalysisId) =>
            new Promise((resolve) => {
                pending.push(() => resolve({ fileName: `${metaAnalysisId}.nii.gz`, buffer: new ArrayBuffer(8) }));
            })
    );
    return pending;
};

const preferReducedMotion = () => {
    vi.stubGlobal(
        'matchMedia',
        vi.fn().mockImplementation((query: string) => ({
            matches: query.includes('prefers-reduced-motion: reduce'),
            media: query,
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            addListener: vi.fn(),
            removeListener: vi.fn(),
        }))
    );
};

const waitForAllDots = () => waitFor(() => expect(dots()).toHaveLength(5));

describe('LandingBrainViewer', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        Object.assign(canvasFailures, { failFirstShown: false, failAll: false, failed: [] });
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
        vi.unstubAllGlobals();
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

    it('skips a map that fails to render and keeps showing the others', async () => {
        canvasFailures.failFirstShown = true;
        renderViewer();
        await waitFor(() => expect(fetchLandingBrainMap).toHaveBeenCalledTimes(5));
        await waitFor(() => expect(dots()).toHaveLength(4));

        expect(screen.getByTestId('brain-canvas')).not.toHaveTextContent(canvasFailures.failed[0]);
        expect(screen.queryByRole('img', { name: /brain/i })).not.toBeInTheDocument();
    });

    it('shows the static brain image once no loaded map can be rendered', async () => {
        canvasFailures.failAll = true;
        renderViewer();

        expect(await screen.findByRole('img', { name: /brain/i })).toHaveAttribute('src', '/static/brain-analysis.png');
        expect(canvasFailures.failed).toHaveLength(5);
    });

    it('keeps the shown map when another map arrives later', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const pending = deferFetches();
        renderViewer();
        await waitFor(() => expect(pending).toHaveLength(5));

        pending[0]();
        pending[1]();
        await waitFor(() => expect(dots()).toHaveLength(2));
        await act(async () => {
            vi.advanceTimersByTime(11500);
        });
        const shownLabel = shownConceptLabel();

        pending[2]();
        await waitFor(() => expect(dots()).toHaveLength(3));

        expect(shownConceptLabel()).toBe(shownLabel);
    });

    it('waits a full interval before advancing after the visitor moves to another map', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        renderViewer();
        await waitForAllDots();

        await act(async () => {
            vi.advanceTimersByTime(4000);
        });
        fireEvent.click(screen.getByRole('button', { name: /next brain map/i }));
        const chosenLabel = shownConceptLabel();
        await act(async () => {
            vi.advanceTimersByTime(4000);
        });
        expect(shownConceptLabel()).toBe(chosenLabel);

        await act(async () => {
            vi.advanceTimersByTime(2000);
        });
        expect(shownConceptLabel()).not.toBe(chosenLabel);
    });

    it('neither spins nor advances on its own when the visitor prefers reduced motion', async () => {
        preferReducedMotion();
        vi.useFakeTimers({ shouldAdvanceTime: true });
        renderViewer();
        await waitForAllDots();
        const firstLabel = shownConceptLabel();

        await act(async () => {
            vi.advanceTimersByTime(12000);
        });
        expect(shownConceptLabel()).toBe(firstLabel);
        expect(screen.getByTestId('brain-canvas')).toHaveAttribute('data-spin', 'false');

        fireEvent.click(screen.getByRole('button', { name: /next brain map/i }));
        expect(shownConceptLabel()).not.toBe(firstLabel);
    });

    it('spins the brain when motion is allowed', async () => {
        renderViewer();

        expect(await screen.findByTestId('brain-canvas')).toHaveAttribute('data-spin', 'true');
    });
});
