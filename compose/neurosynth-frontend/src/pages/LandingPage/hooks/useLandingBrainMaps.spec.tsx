import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { LANDING_BRAIN_MAP_CONCEPTS } from 'pages/LandingPage/LandingPage.consts';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import fetchLandingBrainMap from 'pages/LandingPage/LandingBrainMap.helpers';
import useLandingBrainMaps from './useLandingBrainMaps';

vi.mock('pages/LandingPage/LandingBrainMap.helpers');

const ALL_CONCEPT_IDS = LANDING_BRAIN_MAP_CONCEPTS.map((concept) => concept.metaAnalysisId);

const requestedIds = () => vi.mocked(fetchLandingBrainMap).mock.calls.map(([metaAnalysisId]) => metaAnalysisId);

describe('useLandingBrainMaps', () => {
    let queryClient: QueryClient;

    const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    beforeEach(() => {
        vi.clearAllMocks();
        queryClient = new QueryClient();
        vi.mocked(fetchLandingBrainMap).mockImplementation(async (metaAnalysisId) => ({
            fileName: `${metaAnalysisId}.nii.gz`,
            buffer: new ArrayBuffer(8),
        }));
    });

    afterEach(() => {
        queryClient.clear();
    });

    it('fetches five different concepts picked from the sixteen', async () => {
        const { result } = renderHook(() => useLandingBrainMaps(), { wrapper });

        await waitFor(() => expect(result.current.maps).toHaveLength(5));

        const ids = requestedIds();
        expect(ids).toHaveLength(5);
        expect(new Set(ids).size).toBe(5);
        ids.forEach((id) => expect(ALL_CONCEPT_IDS).toContain(id));
    });

    it('labels each map with its concept name', async () => {
        const { result } = renderHook(() => useLandingBrainMaps(), { wrapper });

        await waitFor(() => expect(result.current.maps).toHaveLength(5));

        result.current.maps.forEach((map) => {
            const concept = LANDING_BRAIN_MAP_CONCEPTS.find((c) => c.metaAnalysisId === map.metaAnalysisId);
            expect(map.label).toBe(concept?.label);
            expect(map.fileName).toBe(`${map.metaAnalysisId}.nii.gz`);
        });
    });

    it('picks a different set of concepts across page loads', async () => {
        const picks = new Set<string>();
        for (let load = 0; load < 6; load++) {
            vi.mocked(fetchLandingBrainMap).mockClear();
            queryClient.clear();
            const { result, unmount } = renderHook(() => useLandingBrainMaps(), { wrapper });
            await waitFor(() => expect(result.current.maps).toHaveLength(5));
            picks.add([...requestedIds()].sort().join(','));
            unmount();
        }

        expect(picks.size).toBeGreaterThan(1);
    });

    it('replaces a map that fails with another concept', async () => {
        let failedId: string | undefined;
        vi.mocked(fetchLandingBrainMap).mockImplementation(async (metaAnalysisId) => {
            if (failedId === undefined) failedId = metaAnalysisId;
            if (metaAnalysisId === failedId) throw new Error('could not load');
            return { fileName: `${metaAnalysisId}.nii.gz`, buffer: new ArrayBuffer(8) };
        });

        const { result } = renderHook(() => useLandingBrainMaps(), { wrapper });

        await waitFor(() => expect(result.current.maps).toHaveLength(5));
        expect(requestedIds()).toHaveLength(6);
        expect(result.current.maps.map((map) => map.metaAnalysisId)).not.toContain(failedId);
        expect(result.current.allFailed).toBe(false);
    });

    it('reports that every map failed once all sixteen concepts fail', async () => {
        vi.mocked(fetchLandingBrainMap).mockRejectedValue(new Error('could not load'));

        const { result } = renderHook(() => useLandingBrainMaps(), { wrapper });

        await waitFor(() => expect(result.current.allFailed).toBe(true));
        expect(new Set(requestedIds()).size).toBe(16);
        expect(result.current.maps).toHaveLength(0);
    });

    it('lists maps in the order they arrive so a late map never lands ahead of an earlier one', async () => {
        const pending = new Map<string, () => void>();
        vi.mocked(fetchLandingBrainMap).mockImplementation(
            (metaAnalysisId) =>
                new Promise((resolve) => {
                    pending.set(metaAnalysisId, () =>
                        resolve({ fileName: `${metaAnalysisId}.nii.gz`, buffer: new ArrayBuffer(8) })
                    );
                })
        );

        const { result } = renderHook(() => useLandingBrainMaps(), { wrapper });
        await waitFor(() => expect(pending.size).toBe(5));
        const [firstRequested, , , , lastRequested] = requestedIds();

        pending.get(lastRequested)?.();
        await waitFor(() => expect(result.current.maps).toHaveLength(1));
        pending.get(firstRequested)?.();
        await waitFor(() => expect(result.current.maps).toHaveLength(2));

        expect(result.current.maps.map((map) => map.metaAnalysisId)).toEqual([lastRequested, firstRequested]);
    });

    it('is loading until every requested map has arrived or failed', async () => {
        const pending: Array<() => void> = [];
        vi.mocked(fetchLandingBrainMap).mockImplementation(
            (metaAnalysisId) =>
                new Promise((resolve) => {
                    pending.push(() => resolve({ fileName: `${metaAnalysisId}.nii.gz`, buffer: new ArrayBuffer(8) }));
                })
        );

        const { result } = renderHook(() => useLandingBrainMaps(), { wrapper });
        await waitFor(() => expect(pending).toHaveLength(5));
        pending.slice(0, 4).forEach((resolve) => resolve());
        await waitFor(() => expect(result.current.maps).toHaveLength(4));
        expect(result.current.isLoading).toBe(true);

        pending[4]();
        await waitFor(() => expect(result.current.isLoading).toBe(false));
        expect(result.current.maps).toHaveLength(5);
    });
});
