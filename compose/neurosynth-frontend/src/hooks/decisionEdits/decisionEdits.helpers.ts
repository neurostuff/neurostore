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
    /** The editor's Auth0 id, served only to the editor themself. */
    user_id: string | null;
    username?: string | null;
    /** The verified channel of the request: "browser" for this website, or an agent's. */
    channel?: string | null;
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

/** An annotation note, as the annotation holds it (with names) and as its saves send it (without). */
export interface IAnnotationNote {
    analysis?: string;
    analysis_name?: string | null;
    study?: string;
    study_name?: string | null;
    study_year?: number | null;
    note?: object | null;
}

/** A study version's PMID, when it is known here. */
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

/**
 * The analyses whose inclusion in a column (a meta-analysis) changed. Only true/false values
 * count, and only for analyses and columns that were there before. Each names the analysis by
 * its id, its name and its study's PMID, which find it again after its study is cloned.
 */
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

/**
 * Editing a study someone else owns clones it: the clone's analyses have new ids, so a save
 * that changes them has no "before" by id. Once the annotation is read again (with names),
 * each such analysis is matched to the one it replaced: same analysis name, same study name and
 * year, in a study that has left the annotation. Ambiguous or unmatched analyses are skipped.
 */
export const cloneEdits = (
    before: IAnnotationNote[],
    fresh: IAnnotationNote[],
    unresolved: IAnnotationNote[],
    decidedBy: string | null,
    pmidOf: TPmidOf = () => null
): IDecisionEditInput[] => {
    const freshById = new Map(fresh.filter((n) => n.analysis).map((n) => [n.analysis as string, n]));
    const studiesNow = new Set(fresh.map((n) => n.study));
    return unresolved.flatMap((saved) => {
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
