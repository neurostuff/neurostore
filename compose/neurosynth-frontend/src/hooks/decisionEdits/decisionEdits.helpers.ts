import { hashKey, type MutationKey } from '@tanstack/react-query';
import type { IAgentActivityEntry } from 'hooks/agentActivity/useAgentActivity';
import annotationQueries from 'hooks/annotations/annotationQueries';
import type { TUpdateAnnotationVariables } from 'hooks/annotations/useUpdateAnnotationById';
import type { NoteCollectionRequest } from 'neurostore-typescript-sdk';
import { ICurationColumn, IPRISMAConfig, ITag } from 'pages/Curation/Curation.types';

export type TDecisionEditKind = 'study' | 'analysis';

export interface IDecisionEditInput {
    kind: TDecisionEditKind;
    item: Record<string, unknown>;
    before: Record<string, unknown> | null;
    after: Record<string, unknown>;
    decided_by?: string | null;
    note?: string | null;
}

export interface IDecisionEdit extends IDecisionEditInput {
    id: number;
    project_id: string;
    /** The editor's Auth0 id, served only to the editor themself. */
    user_id: string | null;
    username?: string | null;
    channel?: IAgentActivityEntry['channel'] | 'browser' | null;
    created_at: string;
}

export interface IStudyPlacement {
    column_id: string;
    column: string;
    exclusion_tag_id: string | null;
    exclusion: string | null;
}

export type TPlacements = Map<string, { pmid: string; placement: IStudyPlacement }>;

export const exclusionLabels = (prisma?: Partial<IPRISMAConfig>, tags?: ITag[]): Map<string, string> => {
    const labels = new Map<string, string>();
    const all = [
        ...(tags ?? []),
        ...(prisma?.identification?.exclusionTags ?? []),
        ...(prisma?.screening?.exclusionTags ?? []),
        ...(prisma?.eligibility?.exclusionTags ?? []),
    ];
    for (const tag of all) if (tag?.id) labels.set(tag.id, tag.label);
    return labels;
};

export const placements = (columns: ICurationColumn[] | undefined, labels: Map<string, string>): TPlacements => {
    const out: TPlacements = new Map();
    for (const column of columns ?? []) {
        for (const stub of column.stubStudies ?? []) {
            const tag = stub.exclusionTag ?? null;
            out.set(stub.id, {
                pmid: stub.pmid,
                placement: {
                    column_id: column.id,
                    column: column.name,
                    exclusion_tag_id: tag,
                    exclusion: tag ? (labels.get(tag) ?? null) : null,
                },
            });
        }
    }
    return out;
};

export const studyEdits = (before: TPlacements, after: TPlacements, decidedBy: string | null): IDecisionEditInput[] => {
    const edits: IDecisionEditInput[] = [];
    after.forEach(({ pmid, placement }, stubId) => {
        const was = before.get(stubId);
        if (!was) return;
        if (
            was.placement.column_id === placement.column_id &&
            was.placement.exclusion_tag_id === placement.exclusion_tag_id
        )
            return;
        edits.push({
            kind: 'study',
            item: { stub_id: stubId, pmid: pmid || null },
            before: { ...was.placement },
            after: { ...placement },
            decided_by: decidedBy,
        });
    });
    return edits;
};

export interface IAnnotationNote {
    analysis?: string;
    analysis_name?: string | null;
    study?: string;
    study_name?: string | null;
    study_year?: number | null;
    note?: object | null;
}

export type TPmidOf = (studyId: string | undefined | null) => string | null | undefined;

const flips = (
    was: IAnnotationNote,
    now: IAnnotationNote,
    item: (column: string) => Record<string, unknown>,
    decidedBy: string | null
): IDecisionEditInput[] => {
    const oldValues = (was.note ?? {}) as Record<string, unknown>;
    const edits: IDecisionEditInput[] = [];
    for (const [column, value] of Object.entries((now.note ?? {}) as Record<string, unknown>)) {
        const old = oldValues[column];
        if (typeof value !== 'boolean' || typeof old !== 'boolean' || old === value) continue;
        edits.push({
            kind: 'analysis',
            item: item(column),
            before: { included: old },
            after: { included: value },
            decided_by: decidedBy,
        });
    }
    return edits;
};

export const analysisEdits = (
    before: IAnnotationNote[],
    after: IAnnotationNote[],
    decidedBy: string | null,
    pmidOf: TPmidOf = () => null
): IDecisionEditInput[] => {
    const previous = new Map(before.filter((n) => n.analysis).map((n) => [n.analysis as string, n]));
    return after.flatMap((note) => {
        const was = note.analysis ? previous.get(note.analysis) : undefined;
        if (!was) return [];
        const studyId = note.study ?? was.study ?? null;
        return flips(
            was,
            note,
            (column) => ({
                analysis_id: note.analysis,
                study_id: studyId,
                column,
                analysis_name: note.analysis_name ?? was.analysis_name ?? null,
                pmid: pmidOf(studyId) ?? null,
            }),
            decidedBy
        );
    });
};

export const cloneEdits = (
    before: IAnnotationNote[],
    fresh: IAnnotationNote[],
    savedToClones: IAnnotationNote[],
    decidedBy: string | null,
    pmidOf: TPmidOf = () => null
): IDecisionEditInput[] => {
    const freshById = new Map(fresh.filter((n) => n.analysis).map((n) => [n.analysis as string, n]));
    const studiesNow = new Set(fresh.map((n) => n.study));
    return savedToClones.flatMap((saved) => {
        const now = saved.analysis ? freshById.get(saved.analysis) : undefined;
        if (!now?.analysis_name) return [];
        const candidates = before.filter(
            (was) =>
                was.analysis_name === now.analysis_name &&
                was.study_name === now.study_name &&
                (was.study_year ?? null) === (now.study_year ?? null) &&
                was.study !== now.study &&
                !studiesNow.has(was.study)
        );
        if (candidates.length !== 1) return [];
        const [was] = candidates;
        return flips(
            was,
            { ...now, note: saved.note ?? now.note },
            (column) => ({
                analysis_id: now.analysis,
                study_id: now.study ?? null,
                column,
                analysis_name: now.analysis_name,
                pmid: pmidOf(now.study) ?? pmidOf(was.study) ?? null,
                previous_analysis_id: was.analysis,
            }),
            decidedBy
        );
    });
};

const UPDATE_ANNOTATION = hashKey(annotationQueries.mutations.update());
const UPDATE_NOTES = hashKey(annotationQueries.mutations.updateNotes());

export const isNotesSave = (mutationKey: MutationKey | undefined) => {
    const key = mutationKey && hashKey(mutationKey);
    return key === UPDATE_ANNOTATION || key === UPDATE_NOTES;
};

export const notesSaved = (
    mutationKey: MutationKey | undefined,
    variables: unknown,
    annotationId: string
): IAnnotationNote[] | undefined => {
    const key = mutationKey && hashKey(mutationKey);
    if (key === UPDATE_ANNOTATION) {
        const { argAnnotationId, annotation } = variables as TUpdateAnnotationVariables;
        if (argAnnotationId !== annotationId) return undefined;
        return (annotation.notes ?? []).filter((note): note is NoteCollectionRequest => typeof note === 'object');
    }
    if (key === UPDATE_NOTES) {
        const prefix = `${annotationId}_`;
        const notes = variables as NoteCollectionRequest[];
        if (!notes.every((note) => note.id?.startsWith(prefix))) return undefined;
        return notes.map((note) => ({ analysis: note.id?.slice(prefix.length), note: note.note }));
    }
    return undefined;
};
