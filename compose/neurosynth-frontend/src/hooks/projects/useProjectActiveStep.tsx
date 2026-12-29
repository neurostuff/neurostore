import useGetMetaAnalysesByIds from 'hooks/metaAnalyses/useGetMetaAnalysesByIds';
import { INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import { MetaAnalysisReturn } from 'neurosynth-compose-typescript-sdk';

type Provenance = INeurosynthProjectReturn['provenance'] | undefined;

const hasCuration = (provenance: Provenance) => (provenance?.curationMetadata?.columns || []).length > 0;

const getActiveStep = (provenance: Provenance, metaAnalysesWithResults: MetaAnalysisReturn[]) => {
    if (!provenance?.extractionMetadata?.studysetId) return hasCuration(provenance) ? 0 : -1;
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
        // A project made through the API (the Neurostore MCP, a script) can start from a studyset,
        // with no curation behind it. Its steps carry on from extraction; curation was skipped, not done.
        curationSkipped: !hasCuration(provenance) && !!provenance?.extractionMetadata?.studysetId,
        metaAnalyses,
        metaAnalysesWithResults,
    };
};

export default useProjectActiveStep;
