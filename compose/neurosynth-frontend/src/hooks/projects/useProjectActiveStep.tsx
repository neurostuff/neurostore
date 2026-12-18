import useGetMetaAnalysesByIds from 'hooks/metaAnalyses/useGetMetaAnalysesByIds';
import { INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import { MetaAnalysisReturn } from 'neurosynth-compose-typescript-sdk';

const getActiveStep = (
    provenance: INeurosynthProjectReturn['provenance'] | undefined,
    metaAnalysesWithResults: MetaAnalysisReturn[]
) => {
    if ((provenance?.curationMetadata?.columns || []).length === 0) return -1;
    if (!provenance?.extractionMetadata?.studysetId) return 0;
    if (!provenance?.metaAnalysisMetadata?.canEditMetaAnalyses) return 1;
    return metaAnalysesWithResults.length > 0 ? 3 : 2;
};

const useProjectActiveStep = (project: Pick<INeurosynthProjectReturn, 'provenance' | 'meta_analyses'>) => {
    const { provenance, meta_analyses = [] } = project;
    const { data } = useGetMetaAnalysesByIds(meta_analyses as string[]);
    const metaAnalyses = (data || []) as MetaAnalysisReturn[];
    const metaAnalysesWithResults = metaAnalyses.filter((analysis) => (analysis.results?.length || 0) > 0);

    return {
        activeStep: getActiveStep(provenance, metaAnalysesWithResults),
        metaAnalyses,
        metaAnalysesWithResults,
    };
};

export default useProjectActiveStep;
