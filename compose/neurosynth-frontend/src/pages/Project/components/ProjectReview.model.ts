import {
    exclusionLabels,
    IAnnotationNote,
    IDecisionEdit,
    IStudyPlacement,
    placements,
} from 'hooks/decisionEdits/decisionEdits.helpers';
import {
    analysisEditKey,
    analysisNameKey,
    describeDecision,
    recordFor,
    studyEditKey,
} from 'hooks/decisionEdits/decisionEdits.records';
import {
    ISynthesizerDecision,
    ISynthesizerQuote,
    ISynthesizerReview,
    ISynthesizerSelection,
} from 'hooks/projects/Project.types';
import { ICurationColumn, ICurationStubStudy, IPRISMAConfig, ITag } from 'pages/Curation/Curation.types';
import { ENeurosynthTagIds } from 'stores/projects/ProjectStore.consts';
import { IReviewChange, PRISMA_COLUMNS, selectionKey, stageOutcome, TStage } from './ProjectReview.changes';

const ELIGIBLE_NON_EXCLUSION_TAGS = new Set(['synthesizer_no_coordinates', 'synthesizer_fulltext_no_analysis']);

export interface IFunnelReason {
    id: string | null;
    label: string;
    count: number;
}

export interface IFunnelStage {
    key: string;
    label: string;
    count: number;
    isFinal?: boolean;
    branchTitle?: string;
    branchSubtitle?: string;
    reasons: IFunnelReason[];
    pendingCount?: number;
    unavailableCount?: number;
    noCoordsCount?: number;
}

export interface IStudySelectionFunnel {
    workflow: 'prisma' | 'simple' | 'snapshot' | 'empty';
    totalRecords: number;
    includedCount: number;
    agentIncludedCount?: number;
    overrideCount: number;
    stages: IFunnelStage[];
}

export interface IStudysetSyncStatus {
    isOutOfSync: boolean;
    excludedStillInStudyset: number;
    includedNotInStudyset: number;
}

export interface IUnifiedScreeningRow {
    id: string;
    pmid: string | null;
    stubId: string | null;
    title: string;
    year: string | number | null;
    journal: string | null;
    abstractText: string | null;
    /** What the project holds RIGHT NOW. */
    currentStatus: 'include' | 'exclude' | 'uncertain' | 'pending';
    currentReason: string | null;
    currentPlacement: IStudyPlacement | null;
    /** Present when the current decision overrides an earlier one. */
    originalLabel: string | null;
    decidedBy: string;
    decidedAt: string | null;
    override?: IReviewChange;
    agreedRecord?: IDecisionEdit;
    /** Borderline / unclear criteria (agent) or Needs Review tag (manual). */
    needsLook: boolean;
    failed: string[];
    unclear: string[];
    agentReason: string | null;
    agentQuotes: ISynthesizerQuote[];
    infoTags: string[];
}

export interface IUnifiedSelectionRow {
    key: string;
    pmid: string;
    analysis: string;
    target: string;
    analysisId: string | null;
    annotationNote: IAnnotationNote | null;
    /** What the project holds RIGHT NOW. */
    currentUsed: boolean;
    /** Present when overridden from the agent's selection. */
    originalUsed: boolean | null;
    originalLabel: string | null;
    override?: IReviewChange;
    agreedRecord?: IDecisionEdit;
    failed: string[];
    agentReason: string | null;
    agentQuotes: ISynthesizerQuote[];
}

/** Find the newest agreement record matching the item's current decision. */
export const agreementRecordFor = (
    byKey: Map<string, IDecisionEdit[]>,
    keys: string[],
    kind: 'study' | 'analysis',
    current: Record<string, unknown> | null | undefined
): IDecisionEdit | undefined => {
    const rec = recordFor(byKey, keys, kind, current);
    return rec && (rec.after as Record<string, unknown> | undefined)?.agreed === true ? rec : undefined;
};

const countByExclusionTag = (
    stubs: ICurationStubStudy[],
    labels: Map<string, string>,
    skipIds?: Set<string>
): IFunnelReason[] => {
    const counts = new Map<string, { label: string; count: number }>();
    for (const stub of stubs) {
        if (!stub.exclusionTag || skipIds?.has(stub.exclusionTag)) continue;
        const label = labels.get(stub.exclusionTag) || stub.exclusionTag;
        const prev = counts.get(stub.exclusionTag);
        counts.set(stub.exclusionTag, { label, count: (prev?.count ?? 0) + 1 });
    }
    return [...counts.entries()]
        .map(([id, { label, count }]) => ({ id, label, count }))
        .sort((a, b) => b.count - a.count);
};

const sourceSummary = (columns: ICurationColumn[], fallbackSource?: string): string | undefined => {
    const counts = new Map<string, number>();
    for (const col of columns) {
        for (const stub of col.stubStudies ?? []) {
            const label = stub.identificationSource?.label;
            if (label) counts.set(label, (counts.get(label) ?? 0) + 1);
        }
    }
    if (counts.size > 0) {
        return [...counts.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([label, n]) => `${label} (${n.toLocaleString()})`)
            .join(', ');
    }
    return fallbackSource ? `Retrieved from ${fallbackSource}` : undefined;
};

/**
 * Builds the study selection funnel from the live Compose curation board whenever columns exist
 * (handling both 4-column PRISMA and 2-column Simple workflows), and falls back to Synthesizer's
 * snapshot funnel when no board columns are loaded.
 */
export const buildStudySelectionFunnel = ({
    review,
    columns,
    isPrisma,
    prismaConfig,
    exclusionTags,
    abstractChanges,
    fulltextChanges,
}: {
    review?: ISynthesizerReview;
    columns?: ICurationColumn[];
    isPrisma?: boolean;
    prismaConfig?: Partial<IPRISMAConfig>;
    exclusionTags?: ITag[];
    abstractChanges?: Map<string, IReviewChange>;
    fulltextChanges?: Map<string, IReviewChange>;
}): IStudySelectionFunnel => {
    const cols = columns ?? [];
    const labels = exclusionLabels(prismaConfig, exclusionTags);
    const overriddenPmids = new Set<string>([
        ...(abstractChanges ? abstractChanges.keys() : []),
        ...(fulltextChanges ? fulltextChanges.keys() : []),
    ]);
    const overrideCount = overriddenPmids.size;
    const totalFromBoard = cols.reduce((sum, col) => sum + (col.stubStudies?.length ?? 0), 0);

    // 1. Live PRISMA curation board (4+ columns: Identification -> Screening -> Eligibility -> Included)
    if (cols.length >= 4 && isPrisma && totalFromBoard > 0) {
        const col0 = cols[0].stubStudies ?? [];
        const col1 = cols[1].stubStudies ?? [];
        const col2 = cols[2].stubStudies ?? [];
        const col3 = cols[cols.length - 1].stubStudies ?? [];

        const idExcluded = col0.filter((s) => !!s.exclusionTag);
        const idPending = col0.length - idExcluded.length;
        const idReasons = countByExclusionTag(idExcluded, labels);

        const reachedScreening = totalFromBoard - col0.length;
        const scrExcluded = col1.filter((s) => !!s.exclusionTag);
        const scrPending = col1.length - scrExcluded.length;
        const scrReasons = countByExclusionTag(scrExcluded, labels);

        const reachedEligibility = reachedScreening - col1.length;
        const notRetrieved = col2.filter(
            (s) => s.exclusionTag === ENeurosynthTagIds.REPORTS_NOT_RETRIEVED_EXCLUSION_ID
        ).length;
        const noCoords = col2.filter((s) => !!s.exclusionTag && ELIGIBLE_NON_EXCLUSION_TAGS.has(s.exclusionTag)).length;
        const eligSkip = new Set<string>([
            ENeurosynthTagIds.REPORTS_NOT_RETRIEVED_EXCLUSION_ID,
            ...ELIGIBLE_NON_EXCLUSION_TAGS,
        ]);
        const eligExcluded = col2.filter((s) => !!s.exclusionTag && !eligSkip.has(s.exclusionTag));
        const eligPending = col2.filter((s) => !s.exclusionTag).length;
        const eligReasons = countByExclusionTag(eligExcluded, labels, eligSkip);

        const stages: IFunnelStage[] = [
            {
                key: 'records',
                label: 'Records identified',
                count: totalFromBoard,
                branchTitle: idExcluded.length
                    ? `${idExcluded.length.toLocaleString()} removed before screening`
                    : undefined,
                branchSubtitle: sourceSummary(
                    cols,
                    review ? (review.search.source === 'neurostore' ? 'NeuroStore' : 'PubMed') : undefined
                ),
                reasons: idReasons,
                pendingCount: idPending,
            },
            {
                key: 'abstract',
                label: review ? 'Abstract screening' : cols[1].name || 'Screening',
                count: reachedScreening,
                branchTitle: scrExcluded.length
                    ? `${scrExcluded.length.toLocaleString()} excluded at ${review ? 'abstract screening' : 'screening'}`
                    : 'No records excluded at this stage',
                reasons: scrReasons,
                pendingCount: scrPending,
            },
            {
                key: 'fulltext',
                label: review ? 'Full-text screening' : cols[2].name || 'Eligibility',
                count: reachedEligibility,
                branchTitle: eligExcluded.length
                    ? `${eligExcluded.length.toLocaleString()} excluded at ${review ? 'full-text screening' : 'eligibility'}`
                    : notRetrieved || noCoords
                      ? undefined
                      : 'No records excluded at this stage',
                reasons: eligReasons,
                pendingCount: eligPending,
                unavailableCount: notRetrieved,
                noCoordsCount: noCoords,
            },
            {
                key: 'included',
                label: 'Included in studyset',
                count: col3.length,
                isFinal: true,
                branchSubtitle: 'Studies passing all screening stages',
                reasons: [],
            },
        ];

        return {
            workflow: 'prisma',
            totalRecords: totalFromBoard,
            includedCount: col3.length,
            agentIncludedCount: review?.funnel?.included,
            overrideCount,
            stages,
        };
    }

    // 2. Live Single-stage ("Simple") curation board (e.g. Unreviewed -> Included)
    if (cols.length >= 2 && !isPrisma && totalFromBoard > 0) {
        const includedCol = cols[cols.length - 1].stubStudies ?? [];
        const nonIncludedStubs = cols.slice(0, -1).flatMap((c) => c.stubStudies ?? []);
        const excluded = nonIncludedStubs.filter((s) => !!s.exclusionTag);
        const pending = nonIncludedStubs.length - excluded.length;
        const reasons = countByExclusionTag(excluded, labels);

        const stages: IFunnelStage[] = [
            {
                key: 'records',
                label: 'Records identified',
                count: totalFromBoard,
                branchTitle: excluded.length ? `${excluded.length.toLocaleString()} excluded` : undefined,
                branchSubtitle: sourceSummary(cols),
                reasons,
                pendingCount: pending,
            },
            {
                key: 'included',
                label: 'Included in studyset',
                count: includedCol.length,
                isFinal: true,
                branchSubtitle: pending > 0 ? `${pending.toLocaleString()} pending` : 'Single-stage review complete',
                reasons: [],
            },
        ];

        return {
            workflow: 'simple',
            totalRecords: totalFromBoard,
            includedCount: includedCol.length,
            overrideCount,
            stages,
        };
    }

    // 3. Synthesizer snapshot fallback (no curation columns populated)
    if (review) {
        const total = review.funnel.records ?? 0;
        const exclAbs = review.funnel.excluded_abstract ?? 0;
        const notRetr = review.funnel.not_retrieved ?? 0;
        const exclFt = review.funnel.excluded_fulltext ?? 0;
        const noCoords = review.funnel.no_coordinates ?? 0;
        const included = review.funnel.included ?? 0;
        const reachedFt = Math.max(0, total - exclAbs);

        const toReasons = (stage: 'abstract' | 'fulltext'): IFunnelReason[] => {
            const criteria = review.criteria[stage] ?? {};
            return (review.stages[stage]?.exclusions ?? [])
                .filter((r) => r.excluded > 0)
                .map((r) => ({
                    id: r.criterion,
                    label: r.criterion
                        ? `${r.criterion}: ${criteria[r.criterion] || r.criterion}`
                        : 'No specific criterion cited',
                    count: r.excluded,
                }))
                .sort((a, b) => b.count - a.count);
        };

        const stages: IFunnelStage[] = [
            {
                key: 'records',
                label: 'Records identified',
                count: total,
                branchSubtitle: `Retrieved from ${review.search.source === 'neurostore' ? 'NeuroStore' : 'PubMed'}`,
                reasons: [],
            },
            {
                key: 'abstract',
                label: 'Abstract screening',
                count: total,
                branchTitle: exclAbs ? `${exclAbs.toLocaleString()} excluded at abstract screening` : undefined,
                reasons: toReasons('abstract'),
            },
            {
                key: 'fulltext',
                label: 'Full-text screening',
                count: reachedFt,
                branchTitle: exclFt ? `${exclFt.toLocaleString()} excluded at full-text screening` : undefined,
                reasons: toReasons('fulltext'),
                unavailableCount: notRetr,
                noCoordsCount: noCoords,
            },
            {
                key: 'included',
                label: 'Included in studyset',
                count: included,
                isFinal: true,
                branchSubtitle: 'Studies passing all screening stages',
                reasons: [],
            },
        ];

        return {
            workflow: 'snapshot',
            totalRecords: total,
            includedCount: included,
            agentIncludedCount: included,
            overrideCount,
            stages,
        };
    }

    return {
        workflow: 'empty',
        totalRecords: 0,
        includedCount: 0,
        overrideCount: 0,
        stages: [],
    };
};

/** Compares the curation board's Included column against studyset.studyset_studies. */
export const computeStudysetSync = ({
    includedStubs,
    studysetStudies,
}: {
    includedStubs: ICurationStubStudy[];
    studysetStudies?: Array<{ id?: string; curation_stub_uuid?: string | null }>;
}): IStudysetSyncStatus => {
    if (!studysetStudies) {
        return { isOutOfSync: false, excludedStillInStudyset: 0, includedNotInStudyset: 0 };
    }
    const includedIds = new Set(includedStubs.map((s) => s.id));
    const studysetStubIds = new Set(
        studysetStudies.map((assoc) => assoc.curation_stub_uuid).filter((id): id is string => !!id)
    );

    // If a legacy studyset has no curation_stub_uuid links at all, compare counts only when unambiguous.
    if (studysetStubIds.size === 0 && studysetStudies.length > 0) {
        return { isOutOfSync: false, excludedStillInStudyset: 0, includedNotInStudyset: 0 };
    }

    let excludedStillInStudyset = 0;
    studysetStubIds.forEach((stubId) => {
        if (!includedIds.has(stubId)) excludedStillInStudyset++;
    });

    let includedNotInStudyset = 0;
    includedIds.forEach((stubId) => {
        if (!studysetStubIds.has(stubId)) includedNotInStudyset++;
    });

    return {
        isOutOfSync: excludedStillInStudyset > 0 || includedNotInStudyset > 0,
        excludedStillInStudyset,
        includedNotInStudyset,
    };
};

const formatAgentOriginal = (d: ISynthesizerDecision): string => {
    if (d.decision === 'include') return 'Synthesizer: Included';
    if (d.decision === 'exclude') return `Synthesizer: Excluded${d.failed.length ? ` · ${d.failed.join(', ')}` : ''}`;
    return 'Synthesizer: Uncertain';
};

/**
 * Builds unified screening decision rows for a Synthesizer review stage, leading with what
 * Compose holds now (when overridden) and surfacing borderline/unclear calls first.
 */
export const buildAgentScreeningRows = ({
    decisions,
    stage,
    columns,
    prismaConfig,
    exclusionTags,
    changes,
    recordsByKey,
    currentUserSub,
}: {
    decisions: ISynthesizerDecision[];
    stage: TStage;
    columns?: ICurationColumn[];
    prismaConfig?: Partial<IPRISMAConfig>;
    exclusionTags?: ITag[];
    changes: Map<string, IReviewChange>;
    recordsByKey: Map<string, IDecisionEdit[]>;
    currentUserSub?: string;
}): IUnifiedScreeningRow[] => {
    const labels = exclusionLabels(prismaConfig, exclusionTags);
    const byPmid = new Map<string, { stub: ICurationStubStudy; placement: IStudyPlacement }>();
    const map = placements(columns, labels);
    for (const col of columns ?? []) {
        for (const stub of col.stubStudies ?? []) {
            if (!stub.pmid) continue;
            const found = map.get(stub.id);
            if (found) byPmid.set(stub.pmid, { stub, placement: found.placement });
        }
    }

    const rows: IUnifiedScreeningRow[] = decisions.map((d) => {
        const board = byPmid.get(d.pmid);
        const override = changes.get(d.pmid);
        const currentPlacement = board?.placement ?? null;
        const liveOutcome = currentPlacement ? stageOutcome(currentPlacement, stage) : null;

        let currentStatus: IUnifiedScreeningRow['currentStatus'] =
            d.decision === 'include' || d.decision === 'exclude' || d.decision === 'uncertain' ? d.decision : 'pending';
        let currentReason: string | null = d.decision === 'exclude' && d.failed.length ? d.failed.join(', ') : null;

        if (override && liveOutcome) {
            currentStatus = liveOutcome;
            if (liveOutcome === 'exclude') {
                currentReason = currentPlacement?.exclusion || override.record?.note || null;
            } else {
                currentReason = override.record?.note || null;
            }
        }

        const keys = [studyEditKey(d.pmid)];
        if (board?.stub.id) keys.push(studyEditKey(board.stub.id));
        const agreedRecord =
            !override && currentPlacement
                ? agreementRecordFor(
                      recordsByKey,
                      keys,
                      'study',
                      currentPlacement as unknown as Record<string, unknown>
                  )
                : undefined;

        const decidedBy = override?.record
            ? override.record.user_id && currentUserSub && override.record.user_id === currentUserSub
                ? 'you'
                : override.record.username || 'the owner'
            : 'Synthesizer';

        const needsLook = !override && (d.decision === 'uncertain' || d.unclear.length > 0);

        return {
            id: d.pmid,
            pmid: d.pmid,
            stubId: board?.stub.id ?? null,
            title: d.title || board?.stub.title || `PMID ${d.pmid}`,
            year: d.year ?? board?.stub.articleYear ?? null,
            journal: d.journal ?? board?.stub.journal ?? null,
            abstractText: board?.stub.abstractText ?? null,
            currentStatus,
            currentReason,
            currentPlacement,
            originalLabel: override ? formatAgentOriginal(d) : null,
            decidedBy,
            decidedAt: override?.record?.created_at ?? null,
            override,
            agreedRecord,
            needsLook,
            failed: d.failed,
            unclear: d.unclear,
            agentReason: d.reason ?? null,
            agentQuotes: d.quotes,
            infoTags: (board?.stub.tags ?? []).map((t) => t.label),
        };
    });

    // Surface uncertain / unclear decisions first while preserving order within each group.
    return [...rows].sort((a, b) => Number(b.needsLook) - Number(a.needsLook));
};

/**
 * Builds unified screening decision rows for a Manual Compose project (PRISMA or Single-stage).
 * Treats any later recorded change in decision-edits as an override.
 */
export const buildManualScreeningRows = ({
    columns,
    isPrisma,
    stageIndex,
    prismaConfig,
    exclusionTags,
    recordsByKey,
    currentUserSub,
}: {
    columns: ICurationColumn[];
    isPrisma: boolean;
    /** For PRISMA: 1 (Screening) or 2 (Eligibility). Ignored for Simple (single-stage). */
    stageIndex: number;
    prismaConfig?: Partial<IPRISMAConfig>;
    exclusionTags?: ITag[];
    recordsByKey: Map<string, IDecisionEdit[]>;
    currentUserSub?: string;
}): IUnifiedScreeningRow[] => {
    const labels = exclusionLabels(prismaConfig, exclusionTags);
    const map = placements(columns, labels);
    const lastColIndex = Math.max(0, columns.length - 1);

    const rows: IUnifiedScreeningRow[] = [];

    columns.forEach((col, colIdx) => {
        // In PRISMA stage view, only include studies that reached this stage (colIdx >= stageIndex).
        if (isPrisma && colIdx < stageIndex) return;

        for (const stub of col.stubStudies ?? []) {
            const placement = map.get(stub.id)?.placement ?? null;
            let currentStatus: IUnifiedScreeningRow['currentStatus'];
            let currentReason: string | null = null;

            if (isPrisma) {
                if (colIdx > stageIndex) {
                    currentStatus = 'include';
                } else if (stub.exclusionTag) {
                    currentStatus = 'exclude';
                    currentReason = labels.get(stub.exclusionTag) || stub.exclusionTag;
                } else {
                    currentStatus = 'pending';
                }
            } else {
                if (colIdx === lastColIndex) {
                    currentStatus = 'include';
                } else if (stub.exclusionTag) {
                    currentStatus = 'exclude';
                    currentReason = labels.get(stub.exclusionTag) || stub.exclusionTag;
                } else {
                    currentStatus = 'pending';
                }
            }

            const keys = [studyEditKey(stub.id)];
            if (stub.pmid) keys.unshift(studyEditKey(stub.pmid));
            const matchingRecord = placement
                ? recordFor(recordsByKey, keys, 'study', placement as unknown as Record<string, unknown>)
                : undefined;

            const isAgreement =
                !!matchingRecord && (matchingRecord.after as Record<string, unknown> | undefined)?.agreed === true;
            const hasOverride = !!matchingRecord && !isAgreement && !!matchingRecord.before;
            const override: IReviewChange | undefined = hasOverride
                ? {
                      kind: 'study',
                      from: describeDecision('study', matchingRecord.before),
                      to: describeDecision('study', matchingRecord.after),
                      record: matchingRecord,
                  }
                : undefined;

            const decidedBy = matchingRecord
                ? matchingRecord.user_id && currentUserSub && matchingRecord.user_id === currentUserSub
                    ? 'you'
                    : matchingRecord.username || 'the owner'
                : 'the owner';

            const needsLook = stub.tags.some((t) => t.id === ENeurosynthTagIds.NEEDS_REVIEW_TAG_ID);

            rows.push({
                id: stub.pmid || stub.id,
                pmid: stub.pmid || null,
                stubId: stub.id,
                title: stub.title || (stub.pmid ? `PMID ${stub.pmid}` : 'Untitled study'),
                year: stub.articleYear || null,
                journal: stub.journal || null,
                abstractText: stub.abstractText || null,
                currentStatus,
                currentReason: currentReason || (override?.record?.note ?? null),
                currentPlacement: placement,
                originalLabel: override ? `Originally: ${override.from}` : null,
                decidedBy,
                decidedAt: matchingRecord?.created_at ?? null,
                override,
                agreedRecord: isAgreement ? matchingRecord : undefined,
                needsLook,
                failed: [],
                unclear: [],
                agentReason: null,
                agentQuotes: [],
                infoTags: stub.tags.map((t) => t.label),
            });
        }
    });

    return [...rows].sort((a, b) => Number(b.needsLook) - Number(a.needsLook));
};

/** Builds unified analysis selection rows leading with the current tick state. */
export const buildSelectionRows = ({
    selections,
    studyNames,
    notes,
    changes,
    recordsByKey,
}: {
    selections: ISynthesizerSelection[];
    studyNames: Record<string, string | null>;
    notes?: IAnnotationNote[];
    changes: Map<string, IReviewChange>;
    recordsByKey: Map<string, IDecisionEdit[]>;
}): IUnifiedSelectionRow[] => {
    const byId = new Map<string, IAnnotationNote>();
    const byName = new Map<string, IAnnotationNote[]>();
    for (const note of notes ?? []) {
        if (note.analysis) byId.set(note.analysis, note);
        const k = `${note.study_name ?? ''}|${note.analysis_name ?? ''}`;
        byName.set(k, [...(byName.get(k) ?? []), note]);
    }

    return selections.map((s) => {
        const key = selectionKey(s);
        const override = changes.get(key);
        const named = byName.get(`${studyNames[s.pmid] ?? ''}|${s.analysis}`);
        const note = (s.analysis_id && byId.get(s.analysis_id)) || (named?.length === 1 ? named[0] : undefined) || null;
        const liveVal = (note?.note as Record<string, unknown> | null | undefined)?.[s.target];
        const currentUsed = typeof liveVal === 'boolean' ? liveVal : s.selected;

        const keys = [analysisNameKey(s.pmid, s.analysis, s.target)];
        if (s.analysis_id) keys.unshift(analysisEditKey(s.analysis_id, s.target));
        if (note?.analysis && note.analysis !== s.analysis_id) keys.unshift(analysisEditKey(note.analysis, s.target));

        const agreedRecord = !override
            ? agreementRecordFor(recordsByKey, keys, 'analysis', { included: currentUsed })
            : undefined;

        return {
            key,
            pmid: s.pmid,
            analysis: s.analysis,
            target: s.target,
            analysisId: note?.analysis ?? s.analysis_id ?? null,
            annotationNote: note,
            currentUsed,
            originalUsed: override ? s.selected : null,
            originalLabel: override ? (s.selected ? 'Synthesizer: Used' : 'Synthesizer: Not used') : null,
            override,
            agreedRecord,
            failed: s.failed,
            agentReason: s.reason ?? null,
            agentQuotes: s.quotes,
        };
    });
};

/**
 * Applies a one-step override to curation board columns:
 * - Include -> moves the stub directly to the Included (last) column and clears exclusionTag.
 * - Exclude -> moves the stub to targetColumnIndex with the chosen exclusionTagId.
 */
export const applyStudyOverrideToColumns = ({
    columns,
    stubId,
    targetDecision,
    stageColumnIndex,
    exclusionTagId,
    labels,
}: {
    columns: ICurationColumn[];
    stubId: string;
    targetDecision: 'include' | 'exclude';
    stageColumnIndex: number;
    exclusionTagId: string | null;
    labels: Map<string, string>;
}): {
    columns: ICurationColumn[];
    pmid: string | null;
    before: IStudyPlacement;
    after: IStudyPlacement;
} | null => {
    if (!columns.length) return null;
    let foundStub: ICurationStubStudy | null = null;
    let fromColIdx = -1;
    for (let i = 0; i < columns.length; i++) {
        const stub = (columns[i].stubStudies ?? []).find((s) => s.id === stubId);
        if (stub) {
            foundStub = stub;
            fromColIdx = i;
            break;
        }
    }
    if (!foundStub || fromColIdx < 0) return null;

    const lastIdx = columns.length - 1;
    const toColIdx =
        targetDecision === 'include' ? lastIdx : Math.max(0, Math.min(stageColumnIndex, Math.max(0, lastIdx - 1)));
    const nextTag = targetDecision === 'include' ? null : exclusionTagId;

    const fromCol = columns[fromColIdx];
    const toCol = columns[toColIdx];

    const before: IStudyPlacement = {
        column_id: fromCol.id,
        column: fromCol.name,
        exclusion_tag_id: foundStub.exclusionTag ?? null,
        exclusion: foundStub.exclusionTag ? (labels.get(foundStub.exclusionTag) ?? null) : null,
    };
    const after: IStudyPlacement = {
        column_id: toCol.id,
        column: toCol.name,
        exclusion_tag_id: nextTag,
        exclusion: nextTag ? (labels.get(nextTag) ?? null) : null,
    };

    const updatedStub: ICurationStubStudy = { ...foundStub, exclusionTag: nextTag };
    const nextColumns = columns.map((col, idx) => {
        const remaining = (col.stubStudies ?? []).filter((s) => s.id !== stubId);
        if (idx === toColIdx) {
            return { ...col, stubStudies: [updatedStub, ...remaining] };
        }
        return { ...col, stubStudies: remaining };
    });

    return {
        columns: nextColumns,
        pmid: foundStub.pmid || null,
        before,
        after,
    };
};

/** Returns the selectable exclusion tags for a stage (PRISMA phase or plain list). */
export const stageExclusionTags = ({
    isPrisma,
    stage,
    prismaConfig,
    exclusionTags,
}: {
    isPrisma: boolean;
    stage: 'abstract' | 'fulltext' | 'simple';
    prismaConfig?: Partial<IPRISMAConfig>;
    exclusionTags?: ITag[];
}): ITag[] => {
    if (!isPrisma || stage === 'simple') return exclusionTags ?? [];
    if (stage === 'abstract') return prismaConfig?.screening?.exclusionTags ?? [];
    return prismaConfig?.eligibility?.exclusionTags ?? [];
};

export const PRISMA_STAGE_INDEX = { abstract: 1, fulltext: 2 } as const;
export { PRISMA_COLUMNS };
