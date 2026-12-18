import { useAuth0 } from '@auth0/auth0-react';
import {
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Link,
    MenuItem,
    Stack,
    Tab,
    Tabs,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { useNoteNextDecisionEdit } from 'components/DecisionEditRecorder/DecisionEditRecorder.context';
import { TYPE_SCALE } from 'global.styles';
import { useUpdateAnnotationByAnnotationAndAnalysisIds } from 'hooks';
import { decisionEditsQueryKey, recordDecisionEdits } from 'hooks/decisionEdits/decisionEdits.api';
import { analysisEditKey, analysisNameKey, studyEditKey } from 'hooks/decisionEdits/decisionEdits.records';
import { ISynthesizerReview } from 'hooks/projects/Project.types';
import { useSnackbar } from 'notistack';
import { ITag } from 'pages/Curation/Curation.types';
import { useMemo, useState } from 'react';
import {
    useProjectCurationColumns,
    useProjectCurationExclusionTags,
    useProjectCurationIsPrisma,
    useProjectCurationPrismaConfig,
    useProjectExtractionAnnotationId,
    useProjectId,
    useProjectManaged,
    useUpdateCurationColumns,
} from 'stores/projects/ProjectStore';
import { PRISMA_STAGE_INDEX, TStage } from './ProjectReview.changes';
import { formatCount } from './ProjectReview.helpers';
import {
    applyStudyOverrideToColumns,
    IUnifiedScreeningRow,
    IUnifiedSelectionRow,
    stageExclusionTags,
} from './ProjectReview.model';
import { SelectionDecisionsList, UnifiedScreeningList } from './ProjectReviewDecisionLists';
import { CriteriaTable, SectionDisclosure } from './ProjectReviewParts';

const STATUS_WORDS: Record<IUnifiedScreeningRow['currentStatus'], string> = {
    include: 'Included',
    exclude: 'Excluded',
    uncertain: 'Uncertain',
    pending: 'Pending',
};

const StudyOverrideDialog = ({
    row,
    exclusionTags,
    onClose,
    onSubmit,
}: {
    row: IUnifiedScreeningRow | null;
    exclusionTags: ITag[];
    onClose: () => void;
    onSubmit: (decision: 'include' | 'exclude', exclusionTagId: string | null, note: string) => void;
}) => {
    const defaultDecision: 'include' | 'exclude' = row?.currentStatus === 'include' ? 'exclude' : 'include';
    const [decision, setDecision] = useState<'include' | 'exclude'>(defaultDecision);
    const [tagId, setTagId] = useState<string>(exclusionTags[0]?.id ?? '');
    const [note, setNote] = useState('');

    if (!row) return null;

    return (
        <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
            <DialogTitle sx={{ fontSize: TYPE_SCALE.heading, fontWeight: 600 }}>Override study decision</DialogTitle>
            <DialogContent>
                <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 500, mb: 0.5 }}>{row.title}</Typography>
                <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', mb: 2 }}>
                    Currently:{' '}
                    {row.currentStatus === 'exclude' && row.currentReason
                        ? `Excluded · ${row.currentReason}`
                        : STATUS_WORDS[row.currentStatus]}
                </Typography>

                <Stack spacing={2}>
                    <ToggleButtonGroup
                        size="small"
                        exclusive
                        value={decision}
                        onChange={(_, v) => v && setDecision(v)}
                        sx={{
                            '& .MuiToggleButton-root': {
                                textTransform: 'none',
                                fontSize: TYPE_SCALE.meta,
                                fontWeight: 600,
                                px: 2,
                            },
                        }}
                    >
                        <ToggleButton value="include">Include study</ToggleButton>
                        <ToggleButton value="exclude">Exclude study</ToggleButton>
                    </ToggleButtonGroup>

                    {decision === 'exclude' && exclusionTags.length > 0 && (
                        <TextField
                            select
                            size="small"
                            label="Exclusion reason"
                            value={tagId}
                            onChange={(e) => setTagId(e.target.value)}
                            InputProps={{ sx: { fontSize: TYPE_SCALE.meta } }}
                            InputLabelProps={{ sx: { fontSize: TYPE_SCALE.meta } }}
                        >
                            {exclusionTags.map((tag) => (
                                <MenuItem key={tag.id} value={tag.id} sx={{ fontSize: TYPE_SCALE.meta }}>
                                    {tag.label}
                                </MenuItem>
                            ))}
                        </TextField>
                    )}

                    <TextField
                        multiline
                        minRows={2}
                        size="small"
                        label="Your reason (optional)"
                        placeholder="Why are you overriding this decision?"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        InputProps={{ sx: { fontSize: TYPE_SCALE.meta } }}
                        InputLabelProps={{ sx: { fontSize: TYPE_SCALE.meta } }}
                    />
                </Stack>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button onClick={onClose} size="small" sx={{ textTransform: 'none', fontSize: TYPE_SCALE.meta }}>
                    Cancel
                </Button>
                <Button
                    variant="contained"
                    disableElevation
                    size="small"
                    onClick={() => onSubmit(decision, decision === 'exclude' ? tagId || null : null, note)}
                    sx={{ textTransform: 'none', fontSize: TYPE_SCALE.meta, fontWeight: 600 }}
                >
                    Save override
                </Button>
            </DialogActions>
        </Dialog>
    );
};

const AnalysisOverrideDialog = ({
    row,
    onClose,
    onSubmit,
}: {
    row: IUnifiedSelectionRow | null;
    onClose: () => void;
    onSubmit: (nextUsed: boolean, note: string) => void;
}) => {
    const [nextUsed, setNextUsed] = useState<boolean>(!(row?.currentUsed ?? false));
    const [note, setNote] = useState('');

    if (!row) return null;

    return (
        <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
            <DialogTitle sx={{ fontSize: TYPE_SCALE.heading, fontWeight: 600 }}>
                Override analysis selection
            </DialogTitle>
            <DialogContent>
                <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 500, mb: 0.5 }}>{row.analysis}</Typography>
                <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', mb: 2 }}>
                    Meta-analysis: {row.target} · Currently: {row.currentUsed ? 'Used' : 'Not used'}
                </Typography>

                <Stack spacing={2}>
                    <ToggleButtonGroup
                        size="small"
                        exclusive
                        value={nextUsed ? 'used' : 'not_used'}
                        onChange={(_, v) => v && setNextUsed(v === 'used')}
                        sx={{
                            '& .MuiToggleButton-root': {
                                textTransform: 'none',
                                fontSize: TYPE_SCALE.meta,
                                fontWeight: 600,
                                px: 2,
                            },
                        }}
                    >
                        <ToggleButton value="used">Use in meta-analysis</ToggleButton>
                        <ToggleButton value="not_used">Do not use</ToggleButton>
                    </ToggleButtonGroup>

                    <TextField
                        multiline
                        minRows={2}
                        size="small"
                        label="Your reason (optional)"
                        placeholder="Why are you overriding this selection?"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        InputProps={{ sx: { fontSize: TYPE_SCALE.meta } }}
                        InputLabelProps={{ sx: { fontSize: TYPE_SCALE.meta } }}
                    />
                </Stack>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button onClick={onClose} size="small" sx={{ textTransform: 'none', fontSize: TYPE_SCALE.meta }}>
                    Cancel
                </Button>
                <Button
                    variant="contained"
                    disableElevation
                    size="small"
                    onClick={() => onSubmit(nextUsed, note)}
                    sx={{ textTransform: 'none', fontSize: TYPE_SCALE.meta, fontWeight: 600 }}
                >
                    Save override
                </Button>
            </DialogActions>
        </Dialog>
    );
};

const DecisionsSection = ({
    review,
    abstractRows,
    fulltextRows,
    selectionRows,
    labels,
    canEdit,
    canReadRecords,
}: {
    review?: ISynthesizerReview;
    abstractRows: IUnifiedScreeningRow[];
    fulltextRows: IUnifiedScreeningRow[];
    selectionRows: IUnifiedSelectionRow[];
    labels: Map<string, string>;
    canEdit: boolean;
    canReadRecords: boolean;
}) => {
    const { user } = useAuth0();
    const queryClient = useQueryClient();
    const { enqueueSnackbar } = useSnackbar();

    const projectId = useProjectId();
    const managed = useProjectManaged();
    const columns = useProjectCurationColumns();
    const isPrisma = useProjectCurationIsPrisma();
    const prismaConfig = useProjectCurationPrismaConfig();
    const exclusionTags = useProjectCurationExclusionTags();
    const annotationId = useProjectExtractionAnnotationId();

    const updateCurationColumns = useUpdateCurationColumns();
    const noteNextDecisionEdit = useNoteNextDecisionEdit();
    const { mutate: updateAnnotation } = useUpdateAnnotationByAnnotationAndAnalysisIds(annotationId);

    const [decisionsOpen, setDecisionsOpen] = useState(false);
    const [stage, setStage] = useState<'abstract' | 'fulltext' | 'selection'>('abstract');
    const [jumpFilter, setJumpFilter] = useState<string>('all');
    const [studyOverrideTarget, setStudyOverrideTarget] = useState<IUnifiedScreeningRow | null>(null);
    const [analysisOverrideTarget, setAnalysisOverrideTarget] = useState<IUnifiedSelectionRow | null>(null);

    const activeOverrideExclusionTags = useMemo(
        () =>
            stageExclusionTags({
                isPrisma,
                stage: !isPrisma ? 'simple' : stage === 'fulltext' ? 'fulltext' : 'abstract',
                prismaConfig,
                exclusionTags,
            }),
        [isPrisma, stage, prismaConfig, exclusionTags]
    );

    const hasPRISMAStages = !!review || (isPrisma && (columns?.length ?? 0) >= 4);

    const totalDecisions = abstractRows.length + fulltextRows.length + selectionRows.length;
    const totalNeedsLook =
        abstractRows.filter((r) => r.needsLook).length + fulltextRows.filter((r) => r.needsLook).length;
    const totalOverridden =
        abstractRows.filter((r) => !!r.override).length +
        fulltextRows.filter((r) => !!r.override).length +
        selectionRows.filter((r) => !!r.override).length;

    const handleAgreeStudy = (row: IUnifiedScreeningRow) => {
        if (!projectId || !row.currentPlacement) return;
        recordDecisionEdits(
            projectId,
            [
                {
                    kind: 'study',
                    item: { stub_id: row.stubId, pmid: row.pmid },
                    before: { ...row.currentPlacement },
                    after: { ...row.currentPlacement, agreed: true },
                    decided_by: managed?.by ?? (review ? 'synthesizer' : null),
                },
            ],
            {
                delayMs: 50,
                onSent: () => queryClient.invalidateQueries({ queryKey: decisionEditsQueryKey(projectId) }),
            }
        );
        enqueueSnackbar('Marked as agreed.', { variant: 'success' });
    };

    const handleSubmitStudyOverride = (
        decision: 'include' | 'exclude',
        exclusionTagId: string | null,
        note: string
    ) => {
        if (!studyOverrideTarget?.stubId || !columns?.length || !projectId) return;
        const stageColIdx = !isPrisma
            ? 0
            : stage === 'fulltext'
              ? PRISMA_STAGE_INDEX.fulltext
              : PRISMA_STAGE_INDEX.abstract;

        const applied = applyStudyOverrideToColumns({
            columns,
            stubId: studyOverrideTarget.stubId,
            targetDecision: decision,
            stageColumnIndex: stageColIdx,
            exclusionTagId,
            labels,
        });
        if (!applied) return;

        const keys = [studyEditKey(studyOverrideTarget.stubId)];
        if (applied.pmid) keys.unshift(studyEditKey(applied.pmid));

        if (managed?.keeps === 'edits') {
            noteNextDecisionEdit(keys, note);
        } else {
            recordDecisionEdits(
                projectId,
                [
                    {
                        kind: 'study',
                        item: { stub_id: studyOverrideTarget.stubId, pmid: applied.pmid },
                        before: { ...applied.before },
                        after: { ...applied.after },
                        decided_by: null,
                        note: note.trim() || null,
                    },
                ],
                {
                    delayMs: 50,
                    onSent: () => queryClient.invalidateQueries({ queryKey: decisionEditsQueryKey(projectId) }),
                }
            );
        }

        updateCurationColumns(applied.columns);
        setStudyOverrideTarget(null);
        enqueueSnackbar('Override saved.', { variant: 'success' });
    };

    const handleAgreeAnalysis = (row: IUnifiedSelectionRow) => {
        if (!projectId) return;
        recordDecisionEdits(
            projectId,
            [
                {
                    kind: 'analysis',
                    item: {
                        analysis_id: row.analysisId,
                        study_id: row.annotationNote?.study ?? null,
                        column: row.target,
                        analysis_name: row.analysis,
                        pmid: row.pmid,
                    },
                    before: { included: row.currentUsed },
                    after: { included: row.currentUsed, agreed: true },
                    decided_by: managed?.by ?? (review ? 'synthesizer' : null),
                },
            ],
            {
                delayMs: 50,
                onSent: () => queryClient.invalidateQueries({ queryKey: decisionEditsQueryKey(projectId) }),
            }
        );
        enqueueSnackbar('Marked as agreed.', { variant: 'success' });
    };

    const handleSubmitAnalysisOverride = (nextUsed: boolean, note: string) => {
        if (!analysisOverrideTarget || !analysisOverrideTarget.analysisId || !annotationId || !projectId) return;
        const keys = [
            analysisEditKey(analysisOverrideTarget.analysisId, analysisOverrideTarget.target),
            analysisNameKey(
                analysisOverrideTarget.pmid,
                analysisOverrideTarget.analysis,
                analysisOverrideTarget.target
            ),
        ];

        if (managed?.keeps === 'edits') {
            noteNextDecisionEdit(keys, note);
        } else {
            recordDecisionEdits(
                projectId,
                [
                    {
                        kind: 'analysis',
                        item: {
                            analysis_id: analysisOverrideTarget.analysisId,
                            study_id: analysisOverrideTarget.annotationNote?.study ?? null,
                            column: analysisOverrideTarget.target,
                            analysis_name: analysisOverrideTarget.analysis,
                            pmid: analysisOverrideTarget.pmid,
                        },
                        before: { included: analysisOverrideTarget.currentUsed },
                        after: { included: nextUsed },
                        decided_by: null,
                        note: note.trim() || null,
                    },
                ],
                {
                    delayMs: 50,
                    onSent: () => queryClient.invalidateQueries({ queryKey: decisionEditsQueryKey(projectId) }),
                }
            );
        }

        const existingNote = (analysisOverrideTarget.annotationNote?.note ?? {}) as Record<string, unknown>;
        updateAnnotation([
            {
                id: `${annotationId}_${analysisOverrideTarget.analysisId}`,
                note: { ...existingNote, [analysisOverrideTarget.target]: nextUsed },
            },
        ]);
        setAnalysisOverrideTarget(null);
        enqueueSnackbar('Override saved.', { variant: 'success' });
    };

    const openDecisionsWithFilter = (targetStage: 'abstract' | 'fulltext' | 'selection', filter: string) => {
        setStage(targetStage);
        setJumpFilter(filter);
        setDecisionsOpen(true);
    };

    if (totalDecisions === 0) return null;

    return (
        <>
            <SectionDisclosure
                title={review ? 'Screening & selection decisions' : 'Screening decisions'}
                summaryMeta={
                    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                        <span>{formatCount(totalDecisions)} decisions</span>
                        {totalNeedsLook > 0 && (
                            <Link
                                component="button"
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    const firstStage = abstractRows.some((r) => r.needsLook) ? 'abstract' : 'fulltext';
                                    openDecisionsWithFilter(firstStage, 'needs_look');
                                }}
                                sx={{
                                    fontSize: TYPE_SCALE.meta,
                                    fontWeight: 600,
                                    color: 'primary.main',
                                    textDecoration: 'none',
                                }}
                            >
                                {formatCount(totalNeedsLook)} need a look
                            </Link>
                        )}
                        {totalOverridden > 0 && (
                            <Link
                                component="button"
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    const firstStage = abstractRows.some((r) => !!r.override)
                                        ? 'abstract'
                                        : fulltextRows.some((r) => !!r.override)
                                          ? 'fulltext'
                                          : 'selection';
                                    openDecisionsWithFilter(firstStage, 'overridden');
                                }}
                                sx={{
                                    fontSize: TYPE_SCALE.meta,
                                    fontWeight: 600,
                                    color: 'warning.dark',
                                    textDecoration: 'none',
                                }}
                            >
                                {formatCount(totalOverridden)} overridden
                            </Link>
                        )}
                    </Box>
                }
                expanded={decisionsOpen}
                onChange={setDecisionsOpen}
                testId="decisions-disclosure"
            >
                {hasPRISMAStages && (
                    <Box sx={{ borderBottom: '1px solid', borderColor: 'divider', mb: 2.5 }}>
                        <Tabs
                            value={stage}
                            onChange={(_, v) => {
                                setStage(v);
                                setJumpFilter('all');
                            }}
                            variant="scrollable"
                            scrollButtons="auto"
                            sx={{
                                minHeight: 40,
                                '& .MuiTab-root': {
                                    textTransform: 'none',
                                    fontSize: TYPE_SCALE.body,
                                    fontWeight: 500,
                                    minHeight: 40,
                                    px: 2,
                                    color: 'text.secondary',
                                    fontVariantNumeric: 'tabular-nums',
                                },
                                '& .Mui-selected': { color: 'primary.main', fontWeight: 600 },
                            }}
                        >
                            <Tab
                                value="abstract"
                                label={`${review ? 'Abstract screening' : 'Screening'} (${formatCount(abstractRows.length)})`}
                            />
                            <Tab
                                value="fulltext"
                                label={`${review ? 'Full-text screening' : 'Eligibility'} (${formatCount(fulltextRows.length)})`}
                            />
                            {review && (
                                <Tab
                                    value="selection"
                                    label={`Analysis selection (${formatCount(review.targets.length)})`}
                                />
                            )}
                        </Tabs>
                    </Box>
                )}

                {stage === 'selection' && review ? (
                    <SelectionDecisionsList
                        key={`selection-${jumpFilter}`}
                        review={review}
                        rows={selectionRows}
                        initialShow={jumpFilter === 'overridden' ? 'overridden' : 'all'}
                        recordsReadable={canReadRecords}
                        canEdit={canEdit}
                        currentUserSub={user?.sub}
                        onAgree={handleAgreeAnalysis}
                        onOverrideClick={setAnalysisOverrideTarget}
                    />
                ) : (
                    <Box key={`${stage}-${jumpFilter}`}>
                        {review && (
                            <CriteriaTable
                                criteria={review.criteria[stage as TStage]}
                                exclusions={review.stages[stage as TStage].exclusions}
                                totalDecisions={review.stages[stage as TStage].decisions.length}
                            />
                        )}
                        <UnifiedScreeningList
                            rows={stage === 'fulltext' && hasPRISMAStages ? fulltextRows : abstractRows}
                            initialFilter={jumpFilter}
                            recordsReadable={canReadRecords}
                            canEdit={canEdit}
                            currentUserSub={user?.sub}
                            onAgree={handleAgreeStudy}
                            onOverrideClick={setStudyOverrideTarget}
                        />
                    </Box>
                )}
            </SectionDisclosure>
            <StudyOverrideDialog
                key={`study-${studyOverrideTarget?.id ?? 'closed'}`}
                row={studyOverrideTarget}
                exclusionTags={activeOverrideExclusionTags}
                onClose={() => setStudyOverrideTarget(null)}
                onSubmit={handleSubmitStudyOverride}
            />
            <AnalysisOverrideDialog
                key={`analysis-${analysisOverrideTarget?.key ?? 'closed'}`}
                row={analysisOverrideTarget}
                onClose={() => setAnalysisOverrideTarget(null)}
                onSubmit={handleSubmitAnalysisOverride}
            />
        </>
    );
};

export default DecisionsSection;
