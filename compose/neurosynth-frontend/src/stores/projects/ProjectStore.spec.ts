import { act, renderHook } from '@testing-library/react';
import { EAnalysisType, INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import {
    useClearProjectStore,
    useInitProjectStore,
    useProjectAnalysisType,
    useProjectCurationColumns,
} from 'stores/projects/ProjectStore';

vi.mock('api/api.config');

describe('ProjectStore initProjectStore', () => {
    beforeEach(() => {
        renderHook(() => useClearProjectStore()).result.current();
    });

    it('keeps the default provenance when the project provenance is null', async () => {
        const initProjectStore = renderHook(() => useInitProjectStore()).result.current;
        await act(async () => {
            await initProjectStore({
                id: 'project-id',
                name: 'project',
                provenance: null,
            } as unknown as INeurosynthProjectReturn);
        });

        expect(renderHook(() => useProjectAnalysisType()).result.current).toEqual(EAnalysisType.CBMA);
        expect(renderHook(() => useProjectCurationColumns()).result.current).toEqual([]);
    });

    it('uses the project provenance when it is present', async () => {
        const initProjectStore = renderHook(() => useInitProjectStore()).result.current;
        await act(async () => {
            await initProjectStore({
                id: 'project-id',
                name: 'project',
                provenance: { type: EAnalysisType.IBMA },
            } as unknown as INeurosynthProjectReturn);
        });

        expect(renderHook(() => useProjectAnalysisType()).result.current).toEqual(EAnalysisType.IBMA);
    });
});
