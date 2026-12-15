import { INeurosynthProjectReturn } from 'hooks/projects/Project.types';

/**
 * Where a project opens. A project a tool pushed with its review (Synthesizer) opens on its Review
 * tab, which says how it was made; one with meta-analyses opens on them; any other, on the project.
 */
export const projectHomePath = (project: Pick<INeurosynthProjectReturn, 'id' | 'provenance'>) => {
    if (project.provenance?.synthesizerReview) return `/projects/${project.id}/review`;
    if (project.provenance?.metaAnalysisMetadata?.canEditMetaAnalyses) return `/projects/${project.id}/meta-analyses`;
    return `/projects/${project.id}`;
};
