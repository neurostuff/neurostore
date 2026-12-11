import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import API from 'api/api.config';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import useGetRecentMetaAnalyses from './useGetRecentMetaAnalyses';

vi.mock('api/api.config', () => ({
    default: { NeurosynthServices: { MetaAnalysisService: { metaAnalysesGet: vi.fn() } } },
}));

const META_ANALYSES = [
    { id: 'ma1', name: 'Working memory ALE' },
    { id: 'ma2', name: 'Fear MKDA' },
];

describe('useGetRecentMetaAnalyses', () => {
    let queryClient: QueryClient;

    const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    beforeEach(() => {
        vi.clearAllMocks();
        queryClient = new QueryClient();
        vi.mocked(API.NeurosynthServices.MetaAnalysisService.metaAnalysesGet).mockResolvedValue({
            data: { metadata: { total_count: 2 }, results: META_ANALYSES },
        } as never);
    });

    afterEach(() => {
        queryClient.clear();
    });

    it("requests the user's 4 most recently updated meta-analyses without nesting", async () => {
        const { result } = renderHook(() => useGetRecentMetaAnalyses('github|user-1'), { wrapper });

        await waitFor(() => expect(result.current.data).toEqual(META_ANALYSES));

        expect(API.NeurosynthServices.MetaAnalysisService.metaAnalysesGet).toHaveBeenCalledWith(
            false,
            undefined,
            1,
            4,
            undefined,
            undefined,
            undefined,
            'updated_at',
            true,
            { params: { user_id: 'github|user-1' } }
        );
    });

    it('waits for a user before requesting anything', () => {
        renderHook(() => useGetRecentMetaAnalyses(undefined), { wrapper });

        expect(API.NeurosynthServices.MetaAnalysisService.metaAnalysesGet).not.toHaveBeenCalled();
    });
});
