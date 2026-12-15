import { useQueryClient } from '@tanstack/react-query';
import annotationQueries from 'hooks/annotations/annotationQueries';
import { decisionEditsQueryKey, recordDecisionEdits } from 'hooks/decisionEdits/decisionEdits.api';
import {
    analysisEdits,
    exclusionLabels,
    IAnnotationNote,
    IDecisionEditInput,
    notesSaved,
    placements,
    studyEdits,
    TPlacements,
} from 'hooks/decisionEdits/decisionEdits.helpers';
import { useEffect, useRef } from 'react';
import {
    useProjectCurationColumns,
    useProjectCurationExclusionTags,
    useProjectCurationPrismaConfig,
    useProjectExtractionAnnotationId,
    useProjectId,
    useProjectManaged,
} from 'stores/projects/ProjectStore';

/**
 * Records the owner's changes to decisions a tool made on this project (neurostore ADR 0026), when
 * the tool declares that it keeps them (provenance.managed.keeps is "edits"):
 * - a record moved to another column, or given another exclusion, on the curation board;
 * - an analysis put in or taken out of a meta-analysis's column in the annotation.
 *
 * It watches the project's state and the annotation's saves, not any one control, so it needs no
 * change to the board or the annotation table. Renders nothing.
 */
const DecisionEditRecorder = () => {
    const queryClient = useQueryClient();
    const projectId = useProjectId();
    const managed = useProjectManaged();
    const columns = useProjectCurationColumns();
    const prisma = useProjectCurationPrismaConfig();
    const exclusionTags = useProjectCurationExclusionTags();
    const annotationId = useProjectExtractionAnnotationId();

    const keeps = !!projectId && managed?.keeps === 'edits';
    const decidedBy = managed?.by ?? null;
    const watchesCuration = keeps && (managed?.parts ?? []).includes('curation');
    const watchesAnnotation = keeps && !!annotationId && (managed?.parts ?? []).includes('annotation');

    const record = useRef((id: string, edits: IDecisionEditInput[]) =>
        recordDecisionEdits(id, edits, {
            onSent: () => queryClient.invalidateQueries({ queryKey: decisionEditsQueryKey(id) }),
        })
    );

    // The board: compare each record's place with the last time the columns changed. A different
    // project (loading, switching) starts again from what was loaded, so a load is never an edit.
    const last = useRef<{ projectId?: string; placements?: TPlacements }>({});
    useEffect(() => {
        const now = placements(columns, exclusionLabels(prisma, exclusionTags));
        const previous = last.current;
        last.current = { projectId, placements: now };
        if (!watchesCuration || !projectId || !previous.placements || previous.projectId !== projectId) return;
        record.current(projectId, studyEdits(previous.placements, now, decidedBy));
        // Only a change to the columns is a change to the board.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [columns, projectId]);

    // The annotation: each save's notes against the notes before it started.
    useEffect(() => {
        if (!watchesAnnotation || !projectId || !annotationId) return;
        const key = annotationQueries.byId(annotationId).queryKey;
        const pending = new Map<number, Map<string, IAnnotationNote>>();
        const saved = new Map<string, IAnnotationNote>();
        const current = () => {
            const notes = new Map<string, IAnnotationNote>();
            const cached = queryClient.getQueryData(key) as { notes?: IAnnotationNote[] } | undefined;
            for (const note of cached?.notes ?? []) if (note.analysis) notes.set(note.analysis, note);
            // Saves already made in this visit win over a cache that may not have refetched yet.
            saved.forEach((note, analysis) => notes.set(analysis, { ...notes.get(analysis), ...note }));
            return notes;
        };
        return queryClient.getMutationCache().subscribe((event) => {
            if (event.type !== 'updated') return;
            const { mutation, action } = event;
            const notes = notesSaved(mutation.state.variables, annotationId);
            if (!notes) return;
            if (action.type === 'pending') {
                // A save with an onMutate reports pending twice; the second may follow an optimistic update.
                if (!pending.has(mutation.mutationId)) pending.set(mutation.mutationId, current());
            } else if (action.type === 'success') {
                const before = pending.get(mutation.mutationId);
                pending.delete(mutation.mutationId);
                if (!before) return;
                const after = notes.map((n) => ({ ...n, study: n.study ?? before.get(n.analysis ?? '')?.study }));
                for (const note of after) if (note.analysis) saved.set(note.analysis, note);
                record.current(projectId, analysisEdits([...before.values()], after, decidedBy));
            } else if (action.type === 'error') {
                pending.delete(mutation.mutationId);
            }
        });
    }, [watchesAnnotation, projectId, annotationId, decidedBy, queryClient]);

    return null;
};

export default DecisionEditRecorder;
