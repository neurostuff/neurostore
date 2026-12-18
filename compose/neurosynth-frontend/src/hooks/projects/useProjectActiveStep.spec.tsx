import { renderHook } from '@testing-library/react';
import useGetMetaAnalysesByIds from 'hooks/metaAnalyses/useGetMetaAnalysesByIds';
import { INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import { vi } from 'vitest';
import useProjectActiveStep from './useProjectActiveStep';

vi.mock('hooks/metaAnalyses/useGetMetaAnalysesByIds', () => ({ default: vi.fn() }));

const project = ({
    curationColumns = [] as object[],
    studysetId = undefined as string | undefined,
    canEditMetaAnalyses = false,
    metaAnalysisIds = [] as string[],
}) =>
    ({
        meta_analyses: metaAnalysisIds,
        provenance: {
            curationMetadata: { columns: curationColumns },
            extractionMetadata: { studysetId, studyStatusList: [] },
            metaAnalysisMetadata: { canEditMetaAnalyses },
        },
    }) as unknown as INeurosynthProjectReturn;

const COLUMNS = [{ id: 'included', name: 'included', stubStudies: [] }];

const returnMetaAnalyses = (metaAnalyses: object[] | undefined) => {
    vi.mocked(useGetMetaAnalysesByIds).mockReturnValue({ data: metaAnalyses } as ReturnType<
        typeof useGetMetaAnalysesByIds
    >);
};

const activeStepOf = (p: INeurosynthProjectReturn) =>
    renderHook(() => useProjectActiveStep(p)).result.current.activeStep;

describe('useProjectActiveStep', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        returnMetaAnalyses(undefined);
    });

    it('is -1 before curation has started', () => {
        expect(activeStepOf(project({}))).toBe(-1);
    });

    it('is 0 during curation', () => {
        expect(activeStepOf(project({ curationColumns: COLUMNS }))).toBe(0);
    });

    it('is 1 during extraction', () => {
        expect(activeStepOf(project({ curationColumns: COLUMNS, studysetId: 'ss1' }))).toBe(1);
    });

    it('is 2 when meta-analyses can be made but none has results', () => {
        returnMetaAnalyses([{ id: 'ma1', results: [] }]);

        expect(
            activeStepOf(
                project({
                    curationColumns: COLUMNS,
                    studysetId: 'ss1',
                    canEditMetaAnalyses: true,
                    metaAnalysisIds: ['ma1'],
                })
            )
        ).toBe(2);
    });

    it('is 3 once a meta-analysis has results', () => {
        returnMetaAnalyses([
            { id: 'ma1', results: [] },
            { id: 'ma2', results: ['result-1'] },
        ]);

        expect(
            activeStepOf(
                project({
                    curationColumns: COLUMNS,
                    studysetId: 'ss1',
                    canEditMetaAnalyses: true,
                    metaAnalysisIds: ['ma1', 'ma2'],
                })
            )
        ).toBe(3);
    });

    it('marks curation skipped, not done, for a project that starts from a studyset', () => {
        returnMetaAnalyses([{ id: 'ma1', results: ['result-1'] }]);

        const { result } = renderHook(() =>
            useProjectActiveStep(project({ studysetId: 'ss1', canEditMetaAnalyses: true, metaAnalysisIds: ['ma1'] }))
        );

        expect(result.current.activeStep).toBe(3);
        expect(result.current.curationSkipped).toBe(true);
    });

    it('is 1 for a project that starts from a studyset and has not reached meta-analyses', () => {
        expect(activeStepOf(project({ studysetId: 'ss1' }))).toBe(1);
    });

    it('does not mark curation skipped once curation has columns, or before there is a studyset', () => {
        const curationSkippedOf = (p: INeurosynthProjectReturn) =>
            renderHook(() => useProjectActiveStep(p)).result.current.curationSkipped;

        expect(curationSkippedOf(project({ curationColumns: COLUMNS, studysetId: 'ss1' }))).toBe(false);
        expect(curationSkippedOf(project({}))).toBe(false);
    });

    it("asks for the project's meta-analyses", () => {
        activeStepOf(project({ metaAnalysisIds: ['ma1', 'ma2'] }));

        expect(useGetMetaAnalysesByIds).toHaveBeenCalledWith(['ma1', 'ma2']);
    });

    it('exposes the meta-analyses and those with results', () => {
        returnMetaAnalyses([
            { id: 'ma1', results: [] },
            { id: 'ma2', results: ['result-1'] },
        ]);

        const { result } = renderHook(() => useProjectActiveStep(project({ metaAnalysisIds: ['ma1', 'ma2'] })));

        expect(result.current.metaAnalyses).toEqual([
            { id: 'ma1', results: [] },
            { id: 'ma2', results: ['result-1'] },
        ]);
        expect(result.current.metaAnalysesWithResults).toEqual([{ id: 'ma2', results: ['result-1'] }]);
    });
});
