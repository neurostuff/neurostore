import { IAnnotationNote, IDecisionEdit, IStudyPlacement } from 'hooks/decisionEdits/decisionEdits.helpers';
import {
    analysisEditKey,
    analysisNameKey,
    describeDecision,
    recordFor,
    studyEditKey,
} from 'hooks/decisionEdits/decisionEdits.records';
import { ISynthesizerDecision, ISynthesizerSelection } from 'hooks/projects/Project.types';

/**
 * Which of an agent's decisions Compose now holds differently (neurostore ADR 0026), so the
 * Review tab can show which decisions are the agent's and which a person made.
 *
 * A decision is changed when the project's state differs from it: the record's place on the
 * curation board for a screening decision, the analysis's tick in the annotation for a selection.
 * That is what the tool itself keeps on its next push. The decision-edit records, when the viewer
 * can read them, only say who made the value that stands and when.
 */

/** The PRISMA columns a tool's board uses, in order; a stage is decided in its own column. */
export const PRISMA_COLUMNS = ['Identification', 'Screening', 'Eligibility', 'Included'];
const STAGE_COLUMN = { abstract: 1, fulltext: 2 } as const;

/**
 * Tags a tool's board gives records it did not exclude at full text: eligible, but without
 * coordinates or an analysis any meta-analysis took; or not screened, for want of a text.
 */
const ELIGIBLE_TAGS = new Set(['synthesizer_no_coordinates', 'synthesizer_fulltext_no_analysis']);
const UNSCREENED_TAGS = new Set(['neurosynth_reports_not_retrieved_exclusion']);

export type TStage = keyof typeof STAGE_COLUMN;

export interface IReviewChange {
    kind: 'study' | 'analysis';
    /** The agent's decision, in words. */
    from: string;
    /** The decision Compose holds now, in words. */
    to: string;
    /** Who made it, and when, if the viewer can read the records and one was kept. */
    record?: IDecisionEdit;
}

/**
 * What a record's place on the board says about a screening stage: past the stage's column it
 * was included; excluded at or before it, it was excluded; otherwise it waits to be screened.
 * A column the tool's board does not have (one a person added or renamed), or a record left
 * unscreened for want of a text, says nothing.
 */
export const stageOutcome = (
    placement: Pick<IStudyPlacement, 'column' | 'exclusion_tag_id'> | null | undefined,
    stage: TStage
): 'include' | 'exclude' | 'pending' | null => {
    if (!placement) return null;
    const at = PRISMA_COLUMNS.indexOf(placement.column);
    if (at < 0) return null;
    const column = STAGE_COLUMN[stage];
    const tag = placement.exclusion_tag_id;
    if (at > column || (at === column && tag && ELIGIBLE_TAGS.has(tag))) return 'include';
    if (tag && UNSCREENED_TAGS.has(tag)) return null;
    return tag ? 'exclude' : 'pending';
};

const agentDecision = (d: ISynthesizerDecision) =>
    d.decision === 'exclude' ? `Excluded${d.failed.length ? ` (${d.failed.join(', ')})` : ''}` : 'Included';

/**
 * The screening decisions of one stage that Compose holds differently, by PMID: the record now
 * sits on the other side of that stage, waits to be screened again, or (as only a record says)
 * a person gave it another exclusion.
 */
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

/** A selection row's key: the study, the analysis by name, and the meta-analysis. */
export const selectionKey = (s: Pick<ISynthesizerSelection, 'pmid' | 'analysis' | 'target'>) =>
    `${s.pmid}|${s.analysis}|${s.target}`;

/**
 * The selections Compose's annotation holds differently, by selection key. The analysis is
 * found by NeuroStore's id, or, after its study was cloned, by its name in a study of the same
 * name.
 */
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
            from: s.selected ? 'Selected' : 'Not selected',
            to: current ? 'selected' : 'not selected',
            record: recordFor(records, keys, 'analysis', { included: current }),
        });
    }
    return out;
};
