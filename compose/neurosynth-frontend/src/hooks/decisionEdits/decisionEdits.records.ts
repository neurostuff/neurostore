import { useMemo } from 'react';
import { useDecisionEdits } from './decisionEdits.api';
import { IDecisionEdit, TDecisionEditKind } from './decisionEdits.helpers';

/**
 * Who changed a decision, and when (neurostore ADR 0026).
 *
 * Whether a decision was changed is not read from these records: it is the project's state
 * differing from the tool's decision, which is what the tool itself keeps on its next push.
 * A record may be missing (a script, a page closed before it was sent) or no longer in effect
 * (a push that overwrote it), so the records only say who made the value that stands, and when:
 * the newest record of the item whose "after" is the value Compose holds now.
 */

/** A study's key, by PMID as the Review tab lists them (the stub id when there is none). */
export const studyEditKey = (pmidOrStubId: string) => `study:${pmidOrStubId}`;

/** An analysis's key: NeuroStore's analysis id and the annotation column (a meta-analysis). */
export const analysisEditKey = (analysisId: string, column: string) => `analysis:${analysisId}:${column}`;

/** An analysis's key by its study's PMID and its name, which survive a study clone. */
export const analysisNameKey = (pmid: string, analysisName: string, column: string) =>
    `analysis-name:${pmid}:${analysisName}:${column}`;

/** Every key a record can be found by. */
export const editKeys = (edit: Pick<IDecisionEdit, 'kind' | 'item'>): string[] => {
    const { item } = edit;
    if (edit.kind === 'study') {
        const id = (item.pmid as string | null) || (item.stub_id as string | null);
        return id ? [studyEditKey(id)] : [];
    }
    if (edit.kind !== 'analysis' || !item.column) return [];
    const column = item.column as string;
    const keys: string[] = [];
    if (item.analysis_id) keys.push(analysisEditKey(item.analysis_id as string, column));
    if (item.previous_analysis_id) keys.push(analysisEditKey(item.previous_analysis_id as string, column));
    if (item.pmid && item.analysis_name) {
        keys.push(analysisNameKey(item.pmid as string, item.analysis_name as string, column));
    }
    return keys;
};

/** A project's records by key, oldest first under each. */
export const recordsByKey = (edits: IDecisionEdit[] | undefined): Map<string, IDecisionEdit[]> => {
    const out = new Map<string, IDecisionEdit[]>();
    for (const edit of edits ?? []) {
        for (const key of editKeys(edit)) out.set(key, [...(out.get(key) ?? []), edit]);
    }
    return out;
};

/** Whether a recorded value is the one Compose holds: a board placement, or an inclusion. */
export const sameDecision = (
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

/**
 * The record behind the value Compose holds for an item: the newest of its records (by any of
 * its keys) whose "after" is that value. Undefined when none is: the change was not recorded.
 */
export const recordFor = (
    byKey: Map<string, IDecisionEdit[]>,
    keys: string[],
    kind: TDecisionEditKind,
    current: Record<string, unknown> | null | undefined
): IDecisionEdit | undefined => {
    let found: IDecisionEdit | undefined;
    for (const key of keys) {
        for (const edit of byKey.get(key) ?? []) {
            if (edit.kind !== kind || !sameDecision(kind, edit.after, current)) continue;
            if (
                !found ||
                edit.created_at > found.created_at ||
                (edit.created_at === found.created_at && edit.id > found.id)
            ) {
                found = edit;
            }
        }
    }
    return found;
};

/** A decision in a few words: a study's column (and exclusion), an analysis's inclusion. */
export const describeDecision = (
    kind: TDecisionEditKind,
    value: Record<string, unknown> | null | undefined
): string => {
    if (!value) return 'none';
    if (kind === 'study') {
        const column = (value.column as string) || 'another column';
        if (!value.exclusion_tag_id) return column;
        const exclusion = value.exclusion as string | undefined;
        return exclusion ? `Excluded at ${column} · ${exclusion}` : `Excluded at ${column}`;
    }
    return value.included ? 'used' : 'not used';
};

/** A project's decision-edit records by key; read only by those who can edit it (the API refuses others). */
export const useDecisionEditRecords = (projectId: string | undefined, enabled = true) => {
    const query = useDecisionEdits(projectId, enabled);
    const byKey = useMemo(() => recordsByKey(query.data), [query.data]);
    return { ...query, byKey };
};
