import { ICurationColumn, IPRISMAConfig, ITag } from 'pages/Curation/Curation.types';

/**
 * Decision edits (neurostore ADR 0026): a person's changes, made here, to decisions a tool made
 * on a project, recorded so the tool keeps them on its next push and can learn from them.
 */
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
    user_id: string | null;
    created_at: string;
}

/** A record's place on the curation board: its column and exclusion. */
export interface IStudyPlacement {
    column_id: string;
    column: string;
    exclusion_tag_id: string | null;
    exclusion: string | null;
}

export type TPlacements = Map<string, { pmid: string; placement: IStudyPlacement }>;

/** Every exclusion tag's label by id, PRISMA's phases and the plain list together. */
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

/** Each record's place on the board, by stub id. */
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

/**
 * The records that moved column or changed exclusion between two boards. A record on only one of
 * them was imported or deleted, which is not a change to a decision.
 */
export const studyEdits = (
    before: TPlacements,
    after: TPlacements,
    decidedBy: string | null
): IDecisionEditInput[] => {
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

/** An annotation note, as the annotation holds it and as its saves send it. */
export interface IAnnotationNote {
    analysis?: string;
    study?: string;
    note?: object | null;
}

/**
 * The analyses whose inclusion in a column (a meta-analysis) changed. Only true/false values
 * count, and only for analyses and columns that were there before.
 */
export const analysisEdits = (
    before: IAnnotationNote[],
    after: IAnnotationNote[],
    decidedBy: string | null
): IDecisionEditInput[] => {
    const previous = new Map(before.filter((n) => n.analysis).map((n) => [n.analysis as string, n]));
    const edits: IDecisionEditInput[] = [];
    for (const note of after) {
        const was = note.analysis ? previous.get(note.analysis) : undefined;
        if (!was) continue;
        const oldValues = (was.note ?? {}) as Record<string, unknown>;
        for (const [column, value] of Object.entries((note.note ?? {}) as Record<string, unknown>)) {
            const old = oldValues[column];
            if (typeof value !== 'boolean' || typeof old !== 'boolean' || old === value) continue;
            edits.push({
                kind: 'analysis',
                item: { analysis_id: note.analysis, study_id: note.study ?? was.study ?? null, column },
                before: { included: old },
                after: { included: value },
                decided_by: decidedBy,
            });
        }
    }
    return edits;
};

/**
 * The notes an annotation save sends, whichever way it saves: the whole annotation
 * ({argAnnotationId, annotation: {notes}}) or some notes ([{id: `${annotationId}_${analysisId}`, note}]).
 * Undefined for any other mutation.
 */
export const notesSaved = (variables: unknown, annotationId: string): IAnnotationNote[] | undefined => {
    const whole = variables as { argAnnotationId?: string; annotation?: { notes?: IAnnotationNote[] } };
    if (whole?.argAnnotationId === annotationId && Array.isArray(whole.annotation?.notes)) {
        return whole.annotation.notes;
    }
    const prefix = `${annotationId}_`;
    if (
        Array.isArray(variables) &&
        variables.length > 0 &&
        variables.every((v) => typeof v?.id === 'string' && v.id.startsWith(prefix))
    ) {
        return variables.map((v: { id: string; note?: object }) => ({
            analysis: v.id.slice(prefix.length),
            note: v.note,
        }));
    }
    return undefined;
};
