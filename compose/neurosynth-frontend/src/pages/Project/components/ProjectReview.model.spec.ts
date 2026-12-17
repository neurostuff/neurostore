import { IDecisionEdit } from 'hooks/decisionEdits/decisionEdits.helpers';
import { recordsByKey } from 'hooks/decisionEdits/decisionEdits.records';
import { ISynthesizerReview } from 'hooks/projects/Project.types';
import { ICurationColumn, ICurationStubStudy, IPRISMAConfig, ITag } from 'pages/Curation/Curation.types';
import { ENeurosynthTagIds } from 'stores/projects/ProjectStore.consts';
import { IReviewChange } from './ProjectReview.changes';
import {
    applyStudyOverrideToColumns,
    buildAgentScreeningRows,
    buildManualScreeningRows,
    buildSelectionRows,
    buildStudySelectionFunnel,
    computeStudysetSync,
} from './ProjectReview.model';

const stub = (overrides: Partial<ICurationStubStudy> = {}): ICurationStubStudy => ({
    id: 'stub-1',
    title: 'Sample study',
    authors: 'Smith et al.',
    keywords: '',
    pmid: '111',
    pmcid: '',
    doi: '',
    articleYear: '2022',
    journal: 'NeuroImage',
    abstractText: 'Sample abstract.',
    articleLink: '',
    exclusionTag: null,
    identificationSource: { id: 'neurostore', label: 'NeuroStore' },
    tags: [],
    ...overrides,
});

const prismaTags: Partial<IPRISMAConfig> = {
    isPrisma: true,
    identification: {
        exclusionTags: [{ id: 'dup', label: 'Duplicate', isExclusionTag: true, isAssignable: true }],
    },
    screening: {
        exclusionTags: [{ id: 'irrel', label: 'Irrelevant', isExclusionTag: true, isAssignable: true }],
    },
    eligibility: {
        exclusionTags: [
            {
                id: ENeurosynthTagIds.REPORTS_NOT_RETRIEVED_EXCLUSION_ID,
                label: 'Reports not retrieved',
                isExclusionTag: true,
                isAssignable: true,
            },
            { id: 'roi', label: 'ROI only', isExclusionTag: true, isAssignable: true },
        ],
    },
};

const simpleTags: ITag[] = [{ id: 'excl', label: 'Out of scope', isExclusionTag: true, isAssignable: true }];

describe('ProjectReview.model', () => {
    it('builds a live PRISMA funnel with override reconciliation counts', () => {
        const columns: ICurationColumn[] = [
            { id: 'c0', name: 'Identification', stubStudies: [stub({ id: 's0', pmid: '10', exclusionTag: 'dup' })] },
            { id: 'c1', name: 'Screening', stubStudies: [stub({ id: 's1', pmid: '11', exclusionTag: 'irrel' })] },
            {
                id: 'c2',
                name: 'Eligibility',
                stubStudies: [
                    stub({ id: 's2', pmid: '12', exclusionTag: ENeurosynthTagIds.REPORTS_NOT_RETRIEVED_EXCLUSION_ID }),
                    stub({ id: 's3', pmid: '13', exclusionTag: 'roi' }),
                ],
            },
            { id: 'c3', name: 'Included', stubStudies: [stub({ id: 's4', pmid: '14' })] },
        ];
        const review = {
            schema: 1,
            search: { source: 'neurostore' },
            funnel: { records: 5, included: 2 },
        } as unknown as ISynthesizerReview;
        const changes = new Map<string, IReviewChange>([
            ['13', { kind: 'study', from: 'Included', to: 'Excluded at Eligibility · ROI only' }],
        ]);

        const funnel = buildStudySelectionFunnel({
            review,
            columns,
            isPrisma: true,
            prismaConfig: prismaTags,
            abstractChanges: new Map(),
            fulltextChanges: changes,
        });

        expect(funnel.workflow).toBe('prisma');
        expect(funnel.totalRecords).toBe(5);
        expect(funnel.includedCount).toBe(1);
        expect(funnel.agentIncludedCount).toBe(2);
        expect(funnel.overrideCount).toBe(1);
        expect(funnel.stages.map((s) => [s.key, s.count])).toEqual([
            ['records', 5],
            ['abstract', 4],
            ['fulltext', 3],
            ['included', 1],
        ]);
        expect(funnel.stages[2].unavailableCount).toBe(1);
        expect(funnel.stages[2].reasons).toEqual([{ id: 'roi', label: 'ROI only', count: 1 }]);
    });

    it('builds a compact 2-stage funnel for manual single-stage (Simple) projects', () => {
        const columns: ICurationColumn[] = [
            {
                id: 'u',
                name: 'Unreviewed',
                stubStudies: [stub({ id: 's1', exclusionTag: 'excl' }), stub({ id: 's2', exclusionTag: null })],
            },
            { id: 'inc', name: 'Included', stubStudies: [stub({ id: 's3' })] },
        ];

        const funnel = buildStudySelectionFunnel({
            columns,
            isPrisma: false,
            exclusionTags: simpleTags,
        });

        expect(funnel.workflow).toBe('simple');
        expect(funnel.totalRecords).toBe(3);
        expect(funnel.includedCount).toBe(1);
        expect(funnel.stages).toHaveLength(2);
        expect(funnel.stages[0].reasons).toEqual([{ id: 'excl', label: 'Out of scope', count: 1 }]);
        expect(funnel.stages[0].pendingCount).toBe(1);
    });

    it('detects board-vs-studyset sync drift in both directions', () => {
        const sync = computeStudysetSync({
            includedStubs: [stub({ id: 'keep' }), stub({ id: 'newly-included' })],
            studysetStudies: [
                { id: 'st-1', curation_stub_uuid: 'keep' },
                { id: 'st-2', curation_stub_uuid: 'now-excluded-1' },
                { id: 'st-3', curation_stub_uuid: 'now-excluded-2' },
            ],
        });

        expect(sync).toEqual({
            isOutOfSync: true,
            excludedStillInStudyset: 2,
            includedNotInStudyset: 1,
        });
    });

    it('leads with current overridden decision and puts unclear decisions first', () => {
        const columns: ICurationColumn[] = [
            { id: 'c0', name: 'Identification', stubStudies: [] },
            {
                id: 'c1',
                name: 'Screening',
                stubStudies: [stub({ id: 's1', pmid: '1', exclusionTag: 'irrel' })],
            },
            { id: 'c2', name: 'Eligibility', stubStudies: [] },
            { id: 'c3', name: 'Included', stubStudies: [stub({ id: 's2', pmid: '2' })] },
        ];
        const overrideRecord: IDecisionEdit = {
            id: 9,
            project_id: 'p1',
            user_id: 'me',
            username: 'alice',
            channel: 'browser',
            kind: 'study',
            item: { stub_id: 's1', pmid: '1' },
            before: { column_id: 'c3', column: 'Included', exclusion_tag_id: null, exclusion: null },
            after: { column_id: 'c1', column: 'Screening', exclusion_tag_id: 'irrel', exclusion: 'Irrelevant' },
            note: 'Wrong task paradigm',
            created_at: '2026-12-17T10:00:00Z',
        };
        const changes = new Map<string, IReviewChange>([
            [
                '1',
                {
                    kind: 'study',
                    from: 'Included',
                    to: 'Excluded at Screening · Irrelevant',
                    record: overrideRecord,
                },
            ],
        ]);

        const rows = buildAgentScreeningRows({
            decisions: [
                {
                    pmid: '1',
                    title: 'Overridden study',
                    decision: 'include',
                    failed: [],
                    unclear: [],
                    reason: 'Agent liked it.',
                    quotes: [],
                },
                {
                    pmid: '2',
                    title: 'Borderline study',
                    decision: 'include',
                    failed: [],
                    unclear: ['I2'],
                    reason: 'Borderline.',
                    quotes: [],
                },
            ],
            stage: 'abstract',
            columns,
            prismaConfig: prismaTags,
            changes,
            recordsByKey: recordsByKey([overrideRecord]),
            currentUserSub: 'me',
        });

        // Borderline study sorts first!
        expect(rows[0].pmid).toBe('2');
        expect(rows[0].needsLook).toBe(true);

        // Overridden study leads with current Excluded decision + reason, and muted Agent original
        expect(rows[1].pmid).toBe('1');
        expect(rows[1].currentStatus).toBe('exclude');
        expect(rows[1].currentReason).toBe('Irrelevant');
        expect(rows[1].originalLabel).toBe('Synthesizer: Included');
        expect(rows[1].decidedBy).toBe('you');
    });

    it('builds manual single-stage rows and applies a one-step override to board columns', () => {
        const columns: ICurationColumn[] = [
            { id: 'u', name: 'Unreviewed', stubStudies: [stub({ id: 's1', pmid: '1', exclusionTag: 'excl' })] },
            { id: 'inc', name: 'Included', stubStudies: [stub({ id: 's2', pmid: '2' })] },
        ];

        const rows = buildManualScreeningRows({
            columns,
            isPrisma: false,
            stageIndex: 0,
            exclusionTags: simpleTags,
            recordsByKey: new Map(),
        });
        expect(rows.map((r) => [r.pmid, r.currentStatus, r.currentReason])).toEqual([
            ['1', 'exclude', 'Out of scope'],
            ['2', 'include', null],
        ]);

        const applied = applyStudyOverrideToColumns({
            columns,
            stubId: 's1',
            targetDecision: 'include',
            stageColumnIndex: 0,
            exclusionTagId: null,
            labels: new Map([['excl', 'Out of scope']]),
        });
        expect(applied).not.toBeNull();
        expect(applied!.columns[0].stubStudies).toHaveLength(0);
        expect(applied!.columns[1].stubStudies.map((s) => s.id)).toEqual(['s1', 's2']);
        expect(applied!.columns[1].stubStudies[0].exclusionTag).toBeNull();
    });

    it('builds analysis selection rows leading with the live annotation state', () => {
        const changes = new Map<string, IReviewChange>([
            ['1|PTSD < controls|ptsd_lt_controls', { kind: 'analysis', from: 'Used', to: 'not used' }],
        ]);
        const rows = buildSelectionRows({
            selections: [
                {
                    pmid: '1',
                    analysis: 'PTSD < controls',
                    target: 'ptsd_lt_controls',
                    selected: true,
                    failed: [],
                    reason: 'Matched.',
                    quotes: [],
                },
            ],
            studyNames: { '1': 'Study one' },
            notes: [
                {
                    analysis: 'a1',
                    study_name: 'Study one',
                    analysis_name: 'PTSD < controls',
                    note: { ptsd_lt_controls: false },
                },
            ],
            changes,
            recordsByKey: new Map(),
        });

        expect(rows[0].currentUsed).toBe(false);
        expect(rows[0].originalLabel).toBe('Synthesizer: Used');
        expect(rows[0].analysisId).toBe('a1');
    });
});
