import { QueryClient, useQueryClient } from '@tanstack/react-query';
import annotationQueries from 'hooks/annotations/annotationQueries';
import {
    consumePendingDecisionNote,
    decisionEditsQueryKey,
    flushAllDecisionEdits,
    recordDecisionEdits,
} from 'hooks/decisionEdits/decisionEdits.api';
import {
    analysisEdits,
    cloneEdits,
    exclusionLabels,
    IAnnotationNote,
    IDecisionEditInput,
    notesSaved,
    placements,
    studyEdits,
    TPlacements,
} from 'hooks/decisionEdits/decisionEdits.helpers';
import { editKeys } from 'hooks/decisionEdits/decisionEdits.records';
import { ICurationMetadata } from 'pages/Curation/Curation.types';
import { useEffect, useRef } from 'react';
import {
    useProjectCurationColumns,
    useProjectCurationExclusionTags,
    useProjectCurationPrismaConfig,
    useProjectExtractionAnnotationId,
    useProjectId,
    useProjectManaged,
} from 'stores/projects/ProjectStore';

const boardSaved = (variables: unknown, projectId: string): Partial<ICurationMetadata> | undefined => {
    const save = variables as {
        projectId?: string;
        project?: { provenance?: { curationMetadata?: ICurationMetadata } };
    };
    const curation = save?.projectId === projectId ? save.project?.provenance?.curationMetadata : undefined;
    return Array.isArray(curation?.columns) ? curation : undefined;
};

/**
 * The curation board of a project save's response, written into the project's query by hand
 * (`setQueryData`), as every save does: useUpdateProject's, and the save queue that replaces it
 * (#2010). A fetch is never manual, so a board read from the server (another tab's save, a tool's
 * push) is never taken for this person's edit.
 */
const boardInResponse = (data: unknown): Partial<ICurationMetadata> | undefined => {
    const response = data as { data?: unknown } | undefined;
    const project = (response && typeof response === 'object' && 'data' in response ? response.data : data) as
        { provenance?: { curationMetadata?: ICurationMetadata } } | undefined;
    const curation = project?.provenance?.curationMetadata;
    return Array.isArray(curation?.columns) ? curation : undefined;
};

const pmidsInCache = (queryClient: QueryClient) => {
    const pmids = new Map<string, string>();
    const take = (study: unknown) => {
        const s = study as { id?: string; pmid?: string | null } | null;
        if (s && typeof s === 'object' && s.id && s.pmid) pmids.set(s.id, s.pmid);
    };
    for (const [, data] of queryClient.getQueriesData({ queryKey: ['studysets'] })) {
        for (const study of ((data as { studies?: unknown[] } | undefined)?.studies ?? []) as unknown[]) take(study);
    }
    for (const [, data] of queryClient.getQueriesData({ queryKey: ['studies'] })) {
        take(data);
        take((data as { data?: unknown } | undefined)?.data);
    }
    return (studyId: string | undefined | null) => (studyId ? pmids.get(studyId) : undefined);
};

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

    const record = useRef((id: string, edits: IDecisionEditInput[]) => {
        const enriched = edits.map((edit) => {
            if (edit.note) return edit;
            const note = consumePendingDecisionNote(editKeys(edit));
            return note ? { ...edit, note } : edit;
        });
        return recordDecisionEdits(id, enriched, {
            onSent: () => queryClient.invalidateQueries({ queryKey: decisionEditsQueryKey(id) }),
        });
    });

    useEffect(() => {
        if (!keeps) return;
        window.addEventListener('pagehide', flushAllDecisionEdits);
        return () => window.removeEventListener('pagehide', flushAllDecisionEdits);
    }, [keeps]);

    const saved = useRef<{ projectId?: string; placements?: TPlacements }>({});
    useEffect(() => {
        if (saved.current.projectId === projectId && saved.current.placements) return;
        saved.current = { projectId, placements: placements(columns, exclusionLabels(prisma, exclusionTags)) };
    }, [columns, projectId, prisma, exclusionTags]);

    useEffect(() => {
        if (!watchesCuration || !projectId) return;
        const projectKey = JSON.stringify(['projects', projectId]);
        const boardSavedNow = (curation: Partial<ICurationMetadata> | undefined) => {
            if (!curation || saved.current.projectId !== projectId || !saved.current.placements) return;
            const now = placements(curation.columns, exclusionLabels(curation.prismaConfig, curation.exclusionTags));
            const before = saved.current.placements;
            saved.current = { projectId, placements: now };
            record.current(projectId, studyEdits(before, now, decidedBy));
        };
        const unsubscribeMutations = queryClient.getMutationCache().subscribe((event) => {
            if (event.type !== 'updated' || event.action.type !== 'success') return;
            boardSavedNow(boardSaved(event.mutation.state.variables, projectId));
        });
        const unsubscribeResponses = queryClient.getQueryCache().subscribe((event) => {
            if (event.type !== 'updated' || event.action.type !== 'success' || !event.action.manual) return;
            if (JSON.stringify(event.query.queryKey) !== projectKey) return;
            boardSavedNow(boardInResponse(event.query.state.data));
        });
        return () => {
            unsubscribeMutations();
            unsubscribeResponses();
        };
    }, [watchesCuration, projectId, decidedBy, queryClient]);

    useEffect(() => {
        if (!watchesAnnotation || !projectId || !annotationId) return;
        const key = annotationQueries.byId(annotationId).queryKey;
        const keyText = JSON.stringify(key);
        const pending = new Map<number, Map<string, IAnnotationNote>>();
        const visit = new Map<string, IAnnotationNote>();
        let unresolved: { before: IAnnotationNote[]; notes: IAnnotationNote[] }[] = [];
        const current = () => {
            const notes = new Map<string, IAnnotationNote>();
            const cached = queryClient.getQueryData(key) as { notes?: IAnnotationNote[] } | undefined;
            for (const note of cached?.notes ?? []) if (note.analysis) notes.set(note.analysis, note);
            visit.forEach((note, analysis) => notes.set(analysis, { ...notes.get(analysis), ...note }));
            return notes;
        };

        const unsubscribeSaves = queryClient.getMutationCache().subscribe((event) => {
            if (event.type !== 'updated') return;
            const { mutation, action } = event;
            const notes = notesSaved(mutation.state.variables, annotationId);
            if (!notes) return;
            if (action.type === 'pending') {
                if (!pending.has(mutation.mutationId)) pending.set(mutation.mutationId, current());
            } else if (action.type === 'success') {
                const before = pending.get(mutation.mutationId);
                pending.delete(mutation.mutationId);
                if (!before) return;
                const after = notes.map((n) => ({ ...n, study: n.study ?? before.get(n.analysis ?? '')?.study }));
                for (const note of after) if (note.analysis) visit.set(note.analysis, note);
                record.current(
                    projectId,
                    analysisEdits([...before.values()], after, decidedBy, pmidsInCache(queryClient))
                );
                const unknown = after.filter((n) => n.analysis && !before.has(n.analysis));
                if (unknown.length) unresolved.push({ before: [...before.values()], notes: unknown });
            } else if (action.type === 'error') {
                pending.delete(mutation.mutationId);
            }
        });

        const unsubscribeReads = queryClient.getQueryCache().subscribe((event) => {
            if (!unresolved.length || event.type !== 'updated' || event.action.type !== 'success') return;
            if (JSON.stringify(event.query.queryKey) !== keyText) return;
            const fresh = (event.query.state.data as { notes?: IAnnotationNote[] } | undefined)?.notes ?? [];
            const pmidOf = pmidsInCache(queryClient);
            const waiting = unresolved;
            unresolved = [];
            for (const { before, notes } of waiting) {
                record.current(projectId, cloneEdits(before, fresh, notes, decidedBy, pmidOf));
            }
        });

        return () => {
            unsubscribeSaves();
            unsubscribeReads();
        };
    }, [watchesAnnotation, projectId, annotationId, decidedBy, queryClient]);

    return null;
};

export default DecisionEditRecorder;
