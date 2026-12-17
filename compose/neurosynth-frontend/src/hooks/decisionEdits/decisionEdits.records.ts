import { useMemo } from 'react';
import { useDecisionEdits } from './decisionEdits.api';
import { IDecisionEdit, TDecisionEditKind } from './decisionEdits.helpers';

export const studyEditKey = (pmidOrStubId: string) => `study:${pmidOrStubId}`;

export const analysisEditKey = (analysisId: string, column: string) => `analysis:${analysisId}:${column}`;

export const analysisNameKey = (pmid: string, analysisName: string, column: string) =>
    `analysis-name:${pmid}:${analysisName}:${column}`;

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

export const recordsByKey = (edits: IDecisionEdit[] | undefined): Map<string, IDecisionEdit[]> => {
    const out = new Map<string, IDecisionEdit[]>();
    for (const edit of edits ?? []) {
        for (const key of editKeys(edit)) out.set(key, [...(out.get(key) ?? []), edit]);
    }
    return out;
};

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

export const useDecisionEditRecords = (projectId: string | undefined, enabled = true) => {
    const query = useDecisionEdits(projectId, enabled);
    const byKey = useMemo(() => recordsByKey(query.data), [query.data]);
    return { ...query, byKey };
};
