import { useMemo } from 'react';
import { useDecisionEdits } from './decisionEdits.api';
import { IDecisionEdit, TDecisionEditKind } from './decisionEdits.helpers';

/**
 * Where a project's decisions stand after the owner's edits: for each decision the owner changed,
 * the tool's value, the value now, and when it last changed. An item changed back to the tool's
 * value no longer stands (neurostore ADR 0026: a withdrawal is a later edit).
 */
export interface IStandingEdit {
    kind: TDecisionEditKind;
    item: Record<string, unknown>;
    /** The value before the first edit: the tool's decision. */
    from: Record<string, unknown> | null;
    /** The value after the last edit. */
    to: Record<string, unknown>;
    /** When the last edit was made, and who made it. */
    at: string;
    userId: string | null;
    note?: string | null;
}

/** A study's key, by PMID as the Review tab lists them (the stub id when there is none). */
export const studyEditKey = (pmidOrStubId: string) => `study:${pmidOrStubId}`;

/** An analysis's key: NeuroStore's analysis id and the annotation column (a meta-analysis). */
export const analysisEditKey = (analysisId: string, column: string) => `analysis:${analysisId}:${column}`;

export const editKey = (edit: Pick<IDecisionEdit, 'kind' | 'item'>): string | undefined => {
    const { item } = edit;
    if (edit.kind === 'study') {
        const id = (item.pmid as string | null) || (item.stub_id as string | null);
        return id ? studyEditKey(id) : undefined;
    }
    if (edit.kind === 'analysis' && item.analysis_id && item.column) {
        return analysisEditKey(item.analysis_id as string, item.column as string);
    }
    return undefined;
};

const sameDecision = (
    kind: TDecisionEditKind,
    a: Record<string, unknown> | null | undefined,
    b: Record<string, unknown> | null | undefined
) => {
    if (!a || !b) return false;
    if (kind === 'study') {
        return a.column_id === b.column_id && (a.exclusion_tag_id ?? null) === (b.exclusion_tag_id ?? null);
    }
    return a.included === b.included;
};

/** The edits that stand, by key, from a project's edits oldest first. */
export const standingEdits = (edits: IDecisionEdit[] | undefined): Map<string, IStandingEdit> => {
    const byKey = new Map<string, IDecisionEdit[]>();
    for (const edit of edits ?? []) {
        const key = editKey(edit);
        if (key) byKey.set(key, [...(byKey.get(key) ?? []), edit]);
    }
    const out = new Map<string, IStandingEdit>();
    byKey.forEach((list, key) => {
        const first = list[0];
        const last = list[list.length - 1];
        if (sameDecision(first.kind, first.before, last.after)) return;
        out.set(key, {
            kind: last.kind,
            item: last.item,
            from: first.before,
            to: last.after,
            at: last.created_at,
            userId: last.user_id,
            note: last.note,
        });
    });
    return out;
};

/** A decision in a few words: a study's column (and exclusion), an analysis's inclusion. */
export const describeDecision = (kind: TDecisionEditKind, value: Record<string, unknown> | null): string => {
    if (!value) return 'none';
    if (kind === 'study') {
        const column = (value.column as string) || 'another column';
        const exclusion = value.exclusion_tag_id ? (value.exclusion as string) || 'excluded' : null;
        return exclusion ? `${column}, excluded: ${exclusion}` : column;
    }
    return value.included ? 'included' : 'not included';
};

/** The owner's standing edits to a project; read only by those who can edit it (the API refuses others). */
export const useStandingDecisionEdits = (projectId: string | undefined, enabled = true) => {
    const query = useDecisionEdits(projectId, enabled);
    const standing = useMemo(() => standingEdits(query.data), [query.data]);
    return { ...query, standing };
};
