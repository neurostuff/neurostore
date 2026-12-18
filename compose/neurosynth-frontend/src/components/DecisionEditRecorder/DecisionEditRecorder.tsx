import { QueryClient, useQueryClient } from '@tanstack/react-query';
import { AxiosResponse } from 'axios';
import annotationQueries from 'hooks/annotations/annotationQueries';
import {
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
    isNotesSave,
    notesSaved,
    placements,
    studyEdits,
    TPlacements,
} from 'hooks/decisionEdits/decisionEdits.helpers';
import { editKeys } from 'hooks/decisionEdits/decisionEdits.records';
import { INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import { ICurationMetadata } from 'pages/Curation/Curation.types';
import { ReactNode, useCallback, useEffect, useRef } from 'react';
import {
    useProjectCurationColumns,
    useProjectCurationExclusionTags,
    useProjectCurationPrismaConfig,
    useProjectExtractionAnnotationId,
    useProjectId,
    useProjectManaged,
} from 'stores/projects/ProjectStore';
import { NoteNextEditContext, TNoteNextEdit } from './DecisionEditRecorder.context';

const boardInResponse = (
    response: AxiosResponse<INeurosynthProjectReturn> | undefined
): Partial<ICurationMetadata> | undefined => {
    const curation = response?.data?.provenance?.curationMetadata;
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

const DecisionEditRecorder = ({ enabled, children }: { enabled: boolean; children?: ReactNode }) => {
    const queryClient = useQueryClient();
    const projectId = useProjectId();
    const managed = useProjectManaged();
    const columns = useProjectCurationColumns();
    const prisma = useProjectCurationPrismaConfig();
    const exclusionTags = useProjectCurationExclusionTags();
    const annotationId = useProjectExtractionAnnotationId();

    const keeps = enabled && !!projectId && managed?.keeps === 'edits';
    const decidedBy = managed?.by ?? null;
    const watchesCuration = keeps && (managed?.parts ?? []).includes('curation');
    const watchesAnnotation = keeps && !!annotationId && (managed?.parts ?? []).includes('annotation');

    const notesAwaitingEdits = useRef(new Map<string, string>());
    const noteNextEdit = useCallback<TNoteNextEdit>((keys, note) => {
        const trimmed = note.trim();
        if (!trimmed) return;
        for (const key of keys) notesAwaitingEdits.current.set(key, trimmed);
    }, []);

    const record = useRef((id: string, edits: IDecisionEditInput[]) => {
        const withNotes = edits.map((edit) => {
            const keys = editKeys(edit);
            const note = keys.map((key) => notesAwaitingEdits.current.get(key)).find(Boolean);
            keys.forEach((key) => notesAwaitingEdits.current.delete(key));
            return note ? { ...edit, note } : edit;
        });
        return recordDecisionEdits(id, withNotes, {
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
        return queryClient.getQueryCache().subscribe((event) => {
            if (event.type !== 'updated' || event.action.type !== 'success' || !event.action.manual) return;
            if (JSON.stringify(event.query.queryKey) !== projectKey) return;
            const curation = boardInResponse(event.query.state.data as AxiosResponse<INeurosynthProjectReturn>);
            if (!curation || saved.current.projectId !== projectId || !saved.current.placements) return;
            const now = placements(curation.columns, exclusionLabels(curation.prismaConfig, curation.exclusionTags));
            const before = saved.current.placements;
            saved.current = { projectId, placements: now };
            record.current(projectId, studyEdits(before, now, decidedBy));
        });
    }, [watchesCuration, projectId, decidedBy, queryClient]);

    useEffect(() => {
        if (!watchesAnnotation || !projectId || !annotationId) return;
        const key = annotationQueries.byId(annotationId).queryKey;
        const keyText = JSON.stringify(key);
        const notesBeforeSave = new Map<number, Map<string, IAnnotationNote>>();
        const savedNotesCacheMayLack = new Map<string, IAnnotationNote>();
        let savedToClonesAwaitingRead: { before: IAnnotationNote[]; notes: IAnnotationNote[] }[] = [];
        const notesNow = () => {
            const notes = new Map<string, IAnnotationNote>();
            const cached = queryClient.getQueryData(key) as { notes?: IAnnotationNote[] } | undefined;
            for (const note of cached?.notes ?? []) if (note.analysis) notes.set(note.analysis, note);
            savedNotesCacheMayLack.forEach((note, analysis) =>
                notes.set(analysis, { ...notes.get(analysis), ...note })
            );
            return notes;
        };

        const unsubscribeSaves = queryClient.getMutationCache().subscribe((event) => {
            const { mutation } = event;
            if (!mutation || !isNotesSave(mutation.options.mutationKey)) return;
            if (event.type === 'added') {
                notesBeforeSave.set(mutation.mutationId, notesNow());
                return;
            }
            if (event.type !== 'updated' || (event.action.type !== 'success' && event.action.type !== 'error')) return;
            const before = notesBeforeSave.get(mutation.mutationId);
            notesBeforeSave.delete(mutation.mutationId);
            if (!before || event.action.type === 'error') return;
            const notes = notesSaved(mutation.options.mutationKey, mutation.state.variables, annotationId);
            if (!notes) return;
            const after = notes.map((n) => ({ ...n, study: n.study ?? before.get(n.analysis ?? '')?.study }));
            for (const note of after) if (note.analysis) savedNotesCacheMayLack.set(note.analysis, note);
            record.current(projectId, analysisEdits([...before.values()], after, decidedBy, pmidsInCache(queryClient)));
            const savedToClones = after.filter((n) => n.analysis && !before.has(n.analysis));
            if (savedToClones.length) {
                savedToClonesAwaitingRead.push({ before: [...before.values()], notes: savedToClones });
            }
        });

        const unsubscribeReads = queryClient.getQueryCache().subscribe((event) => {
            if (!savedToClonesAwaitingRead.length || event.type !== 'updated' || event.action.type !== 'success') {
                return;
            }
            if (JSON.stringify(event.query.queryKey) !== keyText) return;
            const fresh = (event.query.state.data as { notes?: IAnnotationNote[] } | undefined)?.notes ?? [];
            const pmidOf = pmidsInCache(queryClient);
            const waiting = savedToClonesAwaitingRead;
            savedToClonesAwaitingRead = [];
            for (const { before, notes } of waiting) {
                record.current(projectId, cloneEdits(before, fresh, notes, decidedBy, pmidOf));
            }
        });

        return () => {
            unsubscribeSaves();
            unsubscribeReads();
        };
    }, [watchesAnnotation, projectId, annotationId, decidedBy, queryClient]);

    return <NoteNextEditContext.Provider value={noteNextEdit}>{children}</NoteNextEditContext.Provider>;
};

export default DecisionEditRecorder;
