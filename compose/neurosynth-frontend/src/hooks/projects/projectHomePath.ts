import { INeurosynthProjectReturn } from 'hooks/projects/Project.types';

export const projectHomePath = (project: Pick<INeurosynthProjectReturn, 'id' | 'provenance'>) => {
    if (project.provenance?.synthesizerReview) return `/projects/${project.id}/review`;
    if (project.provenance?.metaAnalysisMetadata?.canEditMetaAnalyses) return `/projects/${project.id}/meta-analyses`;
    return `/projects/${project.id}`;
};
