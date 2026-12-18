import { IAnnotationNote, IDecisionEdit, IStudyPlacement } from 'hooks/decisionEdits/decisionEdits.helpers';
import {
    analysisEditKey,
    analysisNameKey,
    describeDecision,
    recordFor,
    studyEditKey,
} from 'hooks/decisionEdits/decisionEdits.records';
import { ISynthesizerDecision, ISynthesizerSelection } from 'hooks/projects/Project.types';

export const PRISMA_COLUMNS = ['Identification', 'Screening', 'Eligibility', 'Included'];
export const PRISMA_STAGE_INDEX = { abstract: 1, fulltext: 2 } as const;

const ELIGIBLE_TAGS = new Set(['synthesizer_no_coordinates', 'synthesizer_fulltext_no_analysis']);
const UNSCREENED_TAGS = new Set(['neurosynth_reports_not_retrieved_exclusion']);

export type TStage = keyof typeof PRISMA_STAGE_INDEX;

export interface IReviewChange {
    kind: 'study' | 'analysis';
    from: string;
    to: string;
    record?: IDecisionEdit;
}

export const stageOutcome = (
    placement: Pick<IStudyPlacement, 'column' | 'exclusion_tag_id'> | null | undefined,
    stage: TStage
): 'include' | 'exclude' | 'pending' | null => {
    if (!placement) return null;
    const at = PRISMA_COLUMNS.indexOf(placement.column);
    if (at < 0) return null;
    const column = PRISMA_STAGE_INDEX[stage];
    const tag = placement.exclusion_tag_id;
    if (at > column || (at === column && tag && ELIGIBLE_TAGS.has(tag))) return 'include';
    if (tag && UNSCREENED_TAGS.has(tag)) return null;
    return tag ? 'exclude' : 'pending';
};

const agentDecision = (d: ISynthesizerDecision) =>
    d.decision === 'exclude' ? `Excluded${d.failed.length ? ` · ${d.failed.join(', ')}` : ''}` : 'Included';

export const screeningChanges = (
    decisions: ISynthesizerDecision[],
    stage: TStage,
    byPmid: Map<string, IStudyPlacement>,
    records: Map<string, IDecisionEdit[]>
): Map<string, IReviewChange> => {
    const out = new Map<string, IReviewChange>();
    for (const d of decisions) {
        if (d.decision !== 'include' && d.decision !== 'exclude') continue;
        const placement = byPmid.get(d.pmid);
        const outcome = stageOutcome(placement, stage);
        if (!placement || !outcome) continue;
        const current = placement as unknown as Record<string, unknown>;
        const record = recordFor(records, [studyEditKey(d.pmid)], 'study', current);
        const before = record?.before as Pick<IStudyPlacement, 'column' | 'exclusion_tag_id'> | null | undefined;
        const otherReason =
            outcome === 'exclude' &&
            !!before &&
            stageOutcome(before, stage) === 'exclude' &&
            (before.exclusion_tag_id ?? null) !== (placement.exclusion_tag_id ?? null);
        if (outcome === d.decision && !otherReason) continue;
        out.set(d.pmid, { kind: 'study', from: agentDecision(d), to: describeDecision('study', current), record });
    }
    return out;
};

export const selectionKey = (s: Pick<ISynthesizerSelection, 'pmid' | 'analysis' | 'target'>) =>
    `${s.pmid}|${s.analysis}|${s.target}`;

export const selectionChanges = (
    selections: ISynthesizerSelection[],
    notes: IAnnotationNote[] | undefined,
    studyNames: Record<string, string | null>,
    records: Map<string, IDecisionEdit[]>
): Map<string, IReviewChange> => {
    const byId = new Map<string, IAnnotationNote>();
    const byName = new Map<string, IAnnotationNote[]>();
    for (const note of notes ?? []) {
        if (note.analysis) byId.set(note.analysis, note);
        const name = `${note.study_name ?? ''}|${note.analysis_name ?? ''}`;
        byName.set(name, [...(byName.get(name) ?? []), note]);
    }
    const out = new Map<string, IReviewChange>();
    for (const s of selections) {
        const named = byName.get(`${studyNames[s.pmid] ?? ''}|${s.analysis}`);
        const note = (s.analysis_id && byId.get(s.analysis_id)) || (named?.length === 1 ? named[0] : undefined);
        const current = (note?.note as Record<string, unknown> | null | undefined)?.[s.target];
        if (typeof current !== 'boolean' || current === s.selected) continue;
        const keys = [analysisNameKey(s.pmid, s.analysis, s.target)];
        if (s.analysis_id) keys.unshift(analysisEditKey(s.analysis_id, s.target));
        if (note?.analysis && note.analysis !== s.analysis_id) keys.unshift(analysisEditKey(note.analysis, s.target));
        out.set(selectionKey(s), {
            kind: 'analysis',
            from: s.selected ? 'Used' : 'Not used',
            to: current ? 'used' : 'not used',
            record: recordFor(records, keys, 'analysis', { included: current }),
        });
    }
    return out;
};
