import { useAuth0 } from '@auth0/auth0-react';
import {
    Check,
    CheckCircleOutline,
    ContentCopy,
    EditOutlined,
    ExpandMore,
    OpenInNew,
    Search,
    SyncOutlined,
} from '@mui/icons-material';
import {
    Accordion,
    AccordionDetails,
    AccordionSummary,
    Alert,
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    InputAdornment,
    Link,
    MenuItem,
    Stack,
    Tab,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    Tabs,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Tooltip,
    Typography,
} from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import ChangedInCompose, { formatActor, formatShortDate } from 'components/ChangedInCompose/ChangedInCompose';
import { mapStubsToStudysetPayload } from 'helpers/Extraction.helpers';
import {
    useGetAnnotationById,
    useGetExtractionSummary,
    useGetMetaAnalysesByIds,
    useGetStudysetNonNestedById,
    useIngest,
    useUpdateAnnotationByAnnotationAndAnalysisIds,
    useUpdateStudyset,
} from 'hooks';
import annotationQueries from 'hooks/annotations/annotationQueries';
import {
    decisionEditsQueryKey,
    recordDecisionEdits,
    setPendingDecisionNote,
} from 'hooks/decisionEdits/decisionEdits.api';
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
    studyEditKey,
    useDecisionEditRecords,
} from 'hooks/decisionEdits/decisionEdits.records';
import { EAnalysisType, ISynthesizerQuote, ISynthesizerReview } from 'hooks/projects/Project.types';
import { BaseStudyReturnInfo } from 'hooks/studies/studyQueries.types';
import studysetQueries from 'hooks/studysets/studysetQueries';
import useGetCurationSummary from 'hooks/useGetCurationSummary';
import useUserCanEdit from 'hooks/useUserCanEdit';
import { BaseStudy } from 'neurostore-typescript-sdk';
import { MetaAnalysisReturn } from 'neurosynth-compose-typescript-sdk';
import { useSnackbar } from 'notistack';
import { ICurationStubStudy, ITag } from 'pages/Curation/Curation.types';
import { SearchDataType } from 'pages/Study/Study.types';
import { useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
    useAllowEditMetaAnalyses,
    useProjectAnalysisType,
    useProjectCurationColumns,
    useProjectCurationExclusionTags,
    useProjectCurationImports,
    useProjectCurationIsPrisma,
    useProjectCurationPrismaConfig,
    useProjectExtractionAnnotationId,
    useProjectExtractionStudysetId,
    useProjectId,
    useProjectManaged,
    useProjectMetaAnalyses,
    useProjectMetaAnalysisCanEdit,
    useProjectOrigin,
    useProjectSynthesizerReview,
    useProjectUser,
    useUpdateCurationColumns,
} from 'stores/projects/ProjectStore';
import { IReviewChange, screeningChanges, selectionChanges, TStage } from './ProjectReview.changes';
import {
    applyStudyOverrideToColumns,
    buildAgentScreeningRows,
    buildManualScreeningRows,
    buildSelectionRows,
    buildStudySelectionFunnel,
    computeStudysetSync,
    IFunnelStage,
    IUnifiedScreeningRow,
    IUnifiedSelectionRow,
    PRISMA_STAGE_INDEX,
    stageExclusionTags,
} from './ProjectReview.model';

/**
 * Unified project overview and review report for both manual (PRISMA or single-stage) and
 * agent-pushed (Synthesizer) meta-analyses. Leads with meta-analysis status and a live study
 * selection funnel, while tucking included studies, screening/selection decisions, and protocol
 * details into collapsible disclosures.
 */

const STUDIES_PAGE = 10;
const DECISIONS_PAGE = 15;
const MAX_VISIBLE_REASONS = 5;

// Strict 3-size body scale aligned with Neurosynth Compose's MUI theme (never below 13px).
const TYPE = {
    heading: '1.0625rem', // 17px section headings
    body: '0.9375rem', // 15px primary prose & study titles
    meta: '0.8125rem', // 13px labels, metadata, table cells, status cells
} as const;

const TRANSITION_BG = {
    transition: 'background-color 160ms cubic-bezier(0.22, 1, 0.36, 1)',
    '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
};

const SURFACE_SX = {
    backgroundColor: 'background.paper',
    border: '1px solid',
    borderColor: 'divider',
    borderRadius: 2,
};

const formatCount = (n: number) => n.toLocaleString();

const formatPercent = (part: number, total: number) => {
    if (!total) return '';
    const pct = (part / total) * 100;
    if (pct > 0 && pct < 1) return '<1%';
    return `${Math.round(pct)}%`;
};

const StatusCell = ({
    status,
    reason,
    labelOverride,
}: {
    status: 'include' | 'exclude' | 'uncertain' | 'pending' | 'used' | 'not_used' | 'ready' | string;
    reason?: string | null;
    labelOverride?: string;
}) => {
    const config =
        status === 'include' || status === 'used' || status === 'ready'
            ? {
                  label:
                      labelOverride || (status === 'used' ? 'Used' : status === 'ready' ? 'Results ready' : 'Included'),
                  bg: 'rgba(76, 175, 80, 0.12)',
                  color: '#2e7d32',
                  dot: '#4caf50',
              }
            : status === 'exclude'
              ? {
                    label: labelOverride || (reason ? `Excluded · ${reason}` : 'Excluded'),
                    bg: '#f1f5f9',
                    color: '#334155',
                    dot: '#dc2626',
                }
              : status === 'uncertain'
                ? {
                      label: labelOverride || 'Uncertain',
                      bg: 'rgba(223, 194, 58, 0.18)',
                      color: '#8a6d0b',
                      dot: '#bfa73f',
                  }
                : status === 'pending'
                  ? {
                        label: labelOverride || 'Pending',
                        bg: '#f1f5f9',
                        color: '#475569',
                        dot: '#94a3b8',
                    }
                  : {
                        label: labelOverride || (status === 'not_used' ? 'Not used' : status),
                        bg: '#f1f5f9',
                        color: '#475569',
                        dot: '#94a3b8',
                    };

    return (
        <Box
            component="span"
            sx={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 0.75,
                px: 1,
                py: 0.3,
                borderRadius: 1,
                backgroundColor: config.bg,
                color: config.color,
                fontSize: TYPE.meta,
                fontWeight: 600,
                lineHeight: 1.35,
                maxWidth: 260,
                flexShrink: 0,
            }}
        >
            <Box
                component="span"
                sx={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    backgroundColor: config.dot,
                    flexShrink: 0,
                }}
            />
            <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {config.label}
            </Box>
        </Box>
    );
};

const CriterionCode = ({ code, tone = 'error' }: { code: string; tone?: 'error' | 'warning' | 'neutral' }) => {
    const styles =
        tone === 'error'
            ? { color: '#c62828', borderColor: 'rgba(198, 40, 40, 0.28)', bg: 'rgba(255, 107, 107, 0.08)' }
            : tone === 'warning'
              ? { color: '#8a6d0b', borderColor: 'rgba(191, 167, 63, 0.4)', bg: 'rgba(223, 194, 58, 0.12)' }
              : { color: '#023e8a', borderColor: 'rgba(0, 119, 182, 0.22)', bg: 'rgba(0, 119, 182, 0.06)' };

    return (
        <Box
            component="span"
            sx={{
                display: 'inline-block',
                px: 0.75,
                py: 0.15,
                borderRadius: 0.75,
                border: '1px solid',
                borderColor: styles.borderColor,
                backgroundColor: styles.bg,
                color: styles.color,
                fontSize: TYPE.meta,
                fontWeight: 600,
                lineHeight: 1.3,
                fontVariantNumeric: 'tabular-nums',
                whiteSpace: 'nowrap',
            }}
        >
            {code}
        </Box>
    );
};

const Quotes = ({ quotes }: { quotes: ISynthesizerQuote[] }) =>
    quotes.length ? (
        <Stack spacing={1} sx={{ mt: 1.5 }}>
            {quotes.map((q, i) => (
                <Box
                    key={i}
                    sx={{
                        borderLeft: '3px solid',
                        borderColor: 'primary.light',
                        backgroundColor: 'background.paper',
                        borderRadius: '0 6px 6px 0',
                        px: 1.5,
                        py: 1,
                        display: 'flex',
                        gap: 1,
                        alignItems: 'baseline',
                    }}
                >
                    {q.criterion && <CriterionCode code={q.criterion} tone="neutral" />}
                    <Typography
                        sx={{
                            fontSize: TYPE.meta,
                            lineHeight: 1.55,
                            color: 'text.secondary',
                            maxWidth: '72ch',
                        }}
                    >
                        “{q.quote}”
                    </Typography>
                </Box>
            ))}
        </Stack>
    ) : null;

const PubMedLink = ({ pmid }: { pmid: string }) => (
    <Link
        href={`https://pubmed.ncbi.nlm.nih.gov/${pmid}/`}
        target="_blank"
        rel="noreferrer"
        sx={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 0.4,
            fontSize: TYPE.meta,
            fontWeight: 500,
            color: 'primary.main',
            textDecoration: 'none',
            '&:hover': { textDecoration: 'underline' },
        }}
    >
        PMID {pmid}
        <OpenInNew sx={{ fontSize: '0.85rem' }} />
    </Link>
);

const AgreedMark = ({ record, currentUserSub }: { record: IDecisionEdit; currentUserSub?: string }) => (
    <Box
        component="span"
        data-testid="agreed-mark"
        sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.4, color: '#2e7d32' }}
    >
        <CheckCircleOutline sx={{ fontSize: '0.85rem' }} />
        <Typography component="span" sx={{ fontSize: TYPE.meta, fontWeight: 500 }}>
            Agreed by {formatActor(record, currentUserSub)} · {formatShortDate(record.created_at)}
        </Typography>
    </Box>
);

/** Collapsed-by-default disclosure matching Synthesizer's report.html structure. */
const SectionDisclosure = ({
    title,
    summaryMeta,
    expanded,
    onChange,
    children,
    testId,
}: {
    title: string;
    summaryMeta?: React.ReactNode;
    expanded: boolean;
    onChange: (next: boolean) => void;
    children: React.ReactNode;
    testId?: string;
}) => (
    <Accordion
        expanded={expanded}
        onChange={(_, isExpanded) => onChange(isExpanded)}
        disableGutters
        elevation={0}
        data-testid={testId}
        sx={{
            ...SURFACE_SX,
            overflow: 'hidden',
            '&:before': { display: 'none' },
        }}
    >
        <AccordionSummary
            expandIcon={<ExpandMore sx={{ color: 'text.secondary' }} />}
            sx={{
                px: { xs: 2, md: 3 },
                py: 0.75,
                ...TRANSITION_BG,
                '&:hover': { backgroundColor: '#f8fafc' },
                '& .MuiAccordionSummary-content': {
                    my: 1,
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'baseline',
                    justifyContent: 'space-between',
                    gap: 1.5,
                    pr: 1,
                },
            }}
        >
            <Typography
                component="h2"
                sx={{
                    fontSize: TYPE.heading,
                    fontWeight: 600,
                    letterSpacing: '-0.015em',
                    color: 'text.primary',
                }}
            >
                {title}
            </Typography>
            {summaryMeta && (
                <Box sx={{ fontSize: TYPE.meta, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
                    {summaryMeta}
                </Box>
            )}
        </AccordionSummary>
        <AccordionDetails
            sx={{
                borderTop: '1px solid',
                borderColor: 'divider',
                p: { xs: 2, md: 3 },
            }}
        >
            {children}
        </AccordionDetails>
    </Accordion>
);

const CriteriaTable = ({
    criteria,
    exclusions,
    totalDecisions,
}: {
    criteria: Record<string, string>;
    exclusions?: { criterion: string | null; excluded: number; only_reason: number }[];
    totalDecisions?: number;
}) => {
    const entries = Object.entries(criteria);
    const byCriterion = new Map((exclusions || []).map((row) => [row.criterion, row]));
    const unattributed = byCriterion.get(null);
    if (!entries.length && !unattributed) return null;

    const maxExcluded = Math.max(1, totalDecisions || 0, ...(exclusions || []).map((row) => row.excluded));

    return (
        <Box
            sx={{
                border: '1px solid',
                borderColor: 'divider',
                borderRadius: 1.5,
                overflow: 'hidden',
                mb: 2,
            }}
        >
            <Table size="small">
                <TableHead>
                    <TableRow sx={{ backgroundColor: '#f8fafc' }}>
                        <TableCell sx={{ fontSize: TYPE.meta, fontWeight: 600, color: 'text.secondary', width: 88 }}>
                            Criterion
                        </TableCell>
                        <TableCell sx={{ fontSize: TYPE.meta, fontWeight: 600, color: 'text.secondary' }}>
                            Definition
                        </TableCell>
                        {exclusions && (
                            <TableCell
                                align="right"
                                sx={{ fontSize: TYPE.meta, fontWeight: 600, color: 'text.secondary', width: 145 }}
                            >
                                Excluded
                            </TableCell>
                        )}
                        {exclusions && (
                            <TableCell
                                align="right"
                                sx={{
                                    fontSize: TYPE.meta,
                                    fontWeight: 600,
                                    color: 'text.secondary',
                                    width: 105,
                                    whiteSpace: 'nowrap',
                                }}
                            >
                                Sole reason
                            </TableCell>
                        )}
                    </TableRow>
                </TableHead>
                <TableBody>
                    {entries.map(([id, text], idx) => {
                        const excluded = byCriterion.get(id)?.excluded || 0;
                        const sole = byCriterion.get(id)?.only_reason || 0;
                        const barWidth = Math.min(100, Math.round((excluded / maxExcluded) * 100));
                        const isLast = !unattributed && idx === entries.length - 1;
                        return (
                            <TableRow key={id} sx={isLast ? { '& td': { borderBottom: 0 } } : undefined}>
                                <TableCell
                                    sx={{
                                        fontSize: TYPE.meta,
                                        fontWeight: 700,
                                        color: 'primary.dark',
                                        whiteSpace: 'nowrap',
                                        verticalAlign: 'top',
                                    }}
                                >
                                    {id}
                                </TableCell>
                                <TableCell sx={{ fontSize: TYPE.meta, color: 'text.primary', lineHeight: 1.45 }}>
                                    {text}
                                </TableCell>
                                {exclusions && (
                                    <TableCell
                                        align="right"
                                        sx={{
                                            fontSize: TYPE.meta,
                                            fontVariantNumeric: 'tabular-nums',
                                            verticalAlign: 'top',
                                        }}
                                    >
                                        <Box
                                            sx={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: 1,
                                                justifyContent: 'flex-end',
                                                width: '100%',
                                            }}
                                        >
                                            <Box
                                                sx={{
                                                    display: { xs: 'none', sm: 'block' },
                                                    width: 60,
                                                    height: 5,
                                                    borderRadius: 99,
                                                    backgroundColor: '#eef2f6',
                                                    overflow: 'hidden',
                                                    flexShrink: 0,
                                                }}
                                            >
                                                {excluded > 0 && (
                                                    <Box
                                                        sx={{
                                                            width: `${Math.max(6, barWidth)}%`,
                                                            height: '100%',
                                                            backgroundColor: 'primary.main',
                                                            borderRadius: 99,
                                                        }}
                                                    />
                                                )}
                                            </Box>
                                            <Box
                                                component="span"
                                                sx={{
                                                    fontWeight: excluded > 0 ? 600 : 400,
                                                    color: excluded > 0 ? 'text.primary' : 'text.secondary',
                                                    minWidth: 26,
                                                    textAlign: 'right',
                                                }}
                                            >
                                                {formatCount(excluded)}
                                            </Box>
                                        </Box>
                                    </TableCell>
                                )}
                                {exclusions && (
                                    <TableCell
                                        align="right"
                                        sx={{
                                            fontSize: TYPE.meta,
                                            fontVariantNumeric: 'tabular-nums',
                                            color: sole > 0 ? 'text.primary' : 'text.secondary',
                                            verticalAlign: 'top',
                                        }}
                                    >
                                        {formatCount(sole)}
                                    </TableCell>
                                )}
                            </TableRow>
                        );
                    })}
                    {unattributed && (
                        <TableRow sx={{ '& td': { borderBottom: 0 } }}>
                            <TableCell />
                            <TableCell sx={{ fontSize: TYPE.meta, fontStyle: 'italic', color: 'text.secondary' }}>
                                No specific criterion cited
                            </TableCell>
                            <TableCell align="right" sx={{ fontSize: TYPE.meta, fontVariantNumeric: 'tabular-nums' }}>
                                {formatCount(unattributed.excluded)}
                            </TableCell>
                            <TableCell
                                align="right"
                                sx={{
                                    fontSize: TYPE.meta,
                                    fontVariantNumeric: 'tabular-nums',
                                    color: 'text.secondary',
                                }}
                            >
                                0
                            </TableCell>
                        </TableRow>
                    )}
                </TableBody>
            </Table>
        </Box>
    );
};

/** 2-column PRISMA / Single-stage flow inspired by Synthesizer's report.html. */
const FunnelRow = ({ stage, totalRecords, isLast }: { stage: IFunnelStage; totalRecords: number; isLast: boolean }) => {
    const [showAllReasons, setShowAllReasons] = useState(false);
    const pct = totalRecords > 0 ? Math.min(100, (stage.count / totalRecords) * 100) : 0;
    const maxReason = Math.max(1, stage.count, ...stage.reasons.map((r) => r.count));
    const visibleReasons = showAllReasons ? stage.reasons : stage.reasons.slice(0, MAX_VISIBLE_REASONS);
    const hiddenCount = stage.reasons.length - visibleReasons.length;
    const hasBranch =
        !!stage.branchTitle ||
        !!stage.branchSubtitle ||
        stage.reasons.length > 0 ||
        !!stage.pendingCount ||
        !!stage.unavailableCount ||
        !!stage.noCoordsCount;

    return (
        <Box
            data-testid={`funnel-row-${stage.key}`}
            sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', md: 'minmax(220px, 280px) 32px minmax(0, 1fr)' },
                borderBottom: isLast ? 'none' : '1px solid',
                borderColor: 'divider',
            }}
        >
            {/* Left stage node */}
            <Box
                sx={{
                    position: 'relative',
                    py: 1.75,
                    pr: { md: 2.5 },
                    pl: stage.isFinal ? 2 : 0,
                    borderRight: { md: '1px solid' },
                    borderColor: 'divider',
                    backgroundColor: stage.isFinal ? 'rgba(0, 119, 182, 0.05)' : 'transparent',
                    boxShadow: stage.isFinal ? 'inset 3px 0 0 #0077b6' : 'none',
                    '&::after': !isLast
                        ? {
                              content: '""',
                              display: { xs: 'none', md: 'block' },
                              position: 'absolute',
                              left: 18,
                              bottom: -5,
                              width: 8,
                              height: 8,
                              borderRight: '1.5px solid #94a3b8',
                              borderBottom: '1.5px solid #94a3b8',
                              backgroundColor: 'background.paper',
                              transform: 'rotate(45deg)',
                              zIndex: 1,
                          }
                        : undefined,
                }}
            >
                <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 1 }}>
                    <Typography
                        sx={{
                            fontSize: TYPE.meta,
                            fontWeight: 600,
                            color: stage.isFinal ? 'primary.dark' : 'text.secondary',
                        }}
                    >
                        {stage.label}
                    </Typography>
                    {totalRecords > 0 && (
                        <Typography
                            sx={{ fontSize: TYPE.meta, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}
                        >
                            {formatPercent(stage.count, totalRecords)}
                        </Typography>
                    )}
                </Box>
                <Typography
                    sx={{
                        fontSize: TYPE.heading,
                        fontWeight: 700,
                        lineHeight: 1.25,
                        color: stage.isFinal ? 'primary.main' : 'text.primary',
                        fontVariantNumeric: 'tabular-nums',
                        mt: 0.25,
                    }}
                >
                    {formatCount(stage.count)}
                </Typography>
                <Box
                    sx={{
                        height: 4,
                        borderRadius: 99,
                        backgroundColor: '#eef2f6',
                        overflow: 'hidden',
                        mt: 0.75,
                    }}
                >
                    {stage.count > 0 && (
                        <Box
                            sx={{
                                width: `${Math.max(2, pct)}%`,
                                height: '100%',
                                borderRadius: 99,
                                backgroundColor: stage.isFinal ? 'primary.main' : '#64748b',
                            }}
                        />
                    )}
                </Box>
            </Box>

            {/* Horizontal branch connector (desktop) */}
            <Box
                sx={{
                    display: { xs: 'none', md: 'flex' },
                    alignItems: 'flex-start',
                    pt: 2.75,
                }}
            >
                {hasBranch && !stage.isFinal && (
                    <Box
                        sx={{
                            width: '100%',
                            height: '1px',
                            backgroundColor: '#cbd5e1',
                            position: 'relative',
                            '&::after': {
                                content: '""',
                                position: 'absolute',
                                right: 0,
                                top: -3,
                                width: 6,
                                height: 6,
                                borderTop: '1.5px solid #94a3b8',
                                borderRight: '1.5px solid #94a3b8',
                                transform: 'rotate(45deg)',
                            },
                        }}
                    />
                )}
            </Box>

            {/* Right branch breakdown */}
            <Box
                sx={{
                    py: { xs: 1, md: 1.75 },
                    pl: { xs: 2, md: 1.75 },
                    pb: { xs: 2, md: 1.75 },
                    borderLeft: { xs: hasBranch ? '2px solid #e2e8f0' : 'none', md: 'none' },
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 0.75,
                    minWidth: 0,
                }}
            >
                {stage.branchTitle && (
                    <Typography
                        sx={{
                            fontSize: TYPE.meta,
                            fontWeight: 600,
                            color: 'text.primary',
                            fontVariantNumeric: 'tabular-nums',
                        }}
                    >
                        {stage.branchTitle}
                    </Typography>
                )}
                {stage.branchSubtitle && (
                    <Typography sx={{ fontSize: TYPE.meta, color: 'text.secondary' }}>
                        {stage.branchSubtitle}
                    </Typography>
                )}

                {visibleReasons.length > 0 && (
                    <Stack spacing={0.5} sx={{ mt: 0.25 }}>
                        {visibleReasons.map((reason) => {
                            const width = Math.min(100, Math.round((reason.count / maxReason) * 100));
                            return (
                                <Box
                                    key={reason.id ?? reason.label}
                                    sx={{
                                        display: 'grid',
                                        gridTemplateColumns: {
                                            xs: 'minmax(0, 1fr) 44px',
                                            sm: 'minmax(0, 1fr) 72px 48px',
                                        },
                                        alignItems: 'center',
                                        gap: 1,
                                    }}
                                >
                                    <Typography
                                        sx={{
                                            fontSize: TYPE.meta,
                                            color: 'text.secondary',
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                            whiteSpace: 'nowrap',
                                        }}
                                        title={reason.label}
                                    >
                                        {reason.label}
                                    </Typography>
                                    <Box
                                        sx={{
                                            display: { xs: 'none', sm: 'block' },
                                            height: 5,
                                            borderRadius: 99,
                                            backgroundColor: '#eef2f6',
                                            overflow: 'hidden',
                                        }}
                                    >
                                        <Box
                                            sx={{
                                                width: `${Math.max(6, width)}%`,
                                                height: '100%',
                                                borderRadius: 99,
                                                backgroundColor: '#94a3b8',
                                            }}
                                        />
                                    </Box>
                                    <Typography
                                        sx={{
                                            fontSize: TYPE.meta,
                                            fontWeight: 600,
                                            color: 'text.primary',
                                            textAlign: 'right',
                                            fontVariantNumeric: 'tabular-nums',
                                        }}
                                    >
                                        {formatCount(reason.count)}
                                    </Typography>
                                </Box>
                            );
                        })}
                    </Stack>
                )}

                {hiddenCount > 0 && (
                    <Link
                        component="button"
                        type="button"
                        onClick={() => setShowAllReasons(true)}
                        sx={{ alignSelf: 'flex-start', fontSize: TYPE.meta, fontWeight: 500, textDecoration: 'none' }}
                    >
                        Show {hiddenCount} more {hiddenCount === 1 ? 'reason' : 'reasons'}
                    </Link>
                )}

                {stage.unavailableCount || stage.noCoordsCount || stage.pendingCount ? (
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, mt: 0.25 }}>
                        {!!stage.unavailableCount && (
                            <Typography
                                sx={{
                                    fontSize: TYPE.meta,
                                    color: 'text.secondary',
                                    fontVariantNumeric: 'tabular-nums',
                                }}
                            >
                                Reports not retrieved: <strong>{formatCount(stage.unavailableCount)}</strong>
                            </Typography>
                        )}
                        {!!stage.noCoordsCount && (
                            <Typography
                                sx={{
                                    fontSize: TYPE.meta,
                                    color: 'text.secondary',
                                    fontVariantNumeric: 'tabular-nums',
                                }}
                            >
                                Eligible, no coordinates available: <strong>{formatCount(stage.noCoordsCount)}</strong>
                            </Typography>
                        )}
                        {!!stage.pendingCount && (
                            <Typography
                                sx={{ fontSize: TYPE.meta, color: 'warning.dark', fontVariantNumeric: 'tabular-nums' }}
                            >
                                Awaiting review: <strong>{formatCount(stage.pendingCount)}</strong>
                            </Typography>
                        )}
                    </Box>
                ) : null}
            </Box>
        </Box>
    );
};

/** Modal dialog for one-step inline Study Override (Include or Exclude with tag + optional reason). */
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
            <DialogTitle sx={{ fontSize: TYPE.heading, fontWeight: 600 }}>Override study decision</DialogTitle>
            <DialogContent>
                <Typography sx={{ fontSize: TYPE.body, fontWeight: 500, mb: 0.5 }}>{row.title}</Typography>
                <Typography sx={{ fontSize: TYPE.meta, color: 'text.secondary', mb: 2 }}>
                    Currently:{' '}
                    {row.currentStatus === 'exclude' && row.currentReason
                        ? `Excluded (${row.currentReason})`
                        : row.currentStatus}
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
                                fontSize: TYPE.meta,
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
                            InputProps={{ sx: { fontSize: TYPE.meta } }}
                            InputLabelProps={{ sx: { fontSize: TYPE.meta } }}
                        >
                            {exclusionTags.map((tag) => (
                                <MenuItem key={tag.id} value={tag.id} sx={{ fontSize: TYPE.meta }}>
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
                        placeholder="Why are you changing this decision?"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        InputProps={{ sx: { fontSize: TYPE.meta } }}
                        InputLabelProps={{ sx: { fontSize: TYPE.meta } }}
                    />
                </Stack>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button onClick={onClose} size="small" sx={{ textTransform: 'none', fontSize: TYPE.meta }}>
                    Cancel
                </Button>
                <Button
                    variant="contained"
                    disableElevation
                    size="small"
                    onClick={() => onSubmit(decision, decision === 'exclude' ? tagId || null : null, note)}
                    sx={{ textTransform: 'none', fontSize: TYPE.meta, fontWeight: 600 }}
                >
                    Save override
                </Button>
            </DialogActions>
        </Dialog>
    );
};

/** Modal dialog for one-step inline Analysis Override (Use or Don't use + optional reason). */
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
            <DialogTitle sx={{ fontSize: TYPE.heading, fontWeight: 600 }}>Override analysis selection</DialogTitle>
            <DialogContent>
                <Typography sx={{ fontSize: TYPE.body, fontWeight: 500, mb: 0.5 }}>{row.analysis}</Typography>
                <Typography sx={{ fontSize: TYPE.meta, color: 'text.secondary', mb: 2 }}>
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
                                fontSize: TYPE.meta,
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
                        placeholder="Why are you changing this selection?"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        InputProps={{ sx: { fontSize: TYPE.meta } }}
                        InputLabelProps={{ sx: { fontSize: TYPE.meta } }}
                    />
                </Stack>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button onClick={onClose} size="small" sx={{ textTransform: 'none', fontSize: TYPE.meta }}>
                    Cancel
                </Button>
                <Button
                    variant="contained"
                    disableElevation
                    size="small"
                    onClick={() => onSubmit(nextUsed, note)}
                    sx={{ textTransform: 'none', fontSize: TYPE.meta, fontWeight: 600 }}
                >
                    Save override
                </Button>
            </DialogActions>
        </Dialog>
    );
};

const matches = (query: string, ...fields: (string | null | undefined)[]) =>
    !query || fields.some((f) => f?.toLowerCase().includes(query.toLowerCase()));

const UnifiedScreeningList = ({
    rows,
    initialFilter = 'all',
    recordsReadable,
    canEdit,
    currentUserSub,
    onAgree,
    onOverrideClick,
}: {
    rows: IUnifiedScreeningRow[];
    initialFilter?: string;
    recordsReadable: boolean;
    canEdit: boolean;
    currentUserSub?: string;
    onAgree: (row: IUnifiedScreeningRow) => void;
    onOverrideClick: (row: IUnifiedScreeningRow) => void;
}) => {
    const [filter, setFilter] = useState<string>(initialFilter);
    const [query, setQuery] = useState('');
    const [shown, setShown] = useState(DECISIONS_PAGE);

    const needsLookCount = rows.filter((r) => r.needsLook).length;
    const overriddenCount = rows.filter((r) => !!r.override).length;
    const includedCount = rows.filter((r) => r.currentStatus === 'include').length;
    const excludedCount = rows.filter((r) => r.currentStatus === 'exclude').length;
    const pendingCount = rows.filter((r) => r.currentStatus === 'pending').length;

    const effectiveFilter =
        (filter === 'needs_look' && !needsLookCount) || (filter === 'overridden' && !overriddenCount) ? 'all' : filter;

    const filtered = rows.filter((r) => {
        if (effectiveFilter === 'needs_look' && !r.needsLook) return false;
        if (effectiveFilter === 'overridden' && !r.override) return false;
        if (effectiveFilter === 'include' && r.currentStatus !== 'include') return false;
        if (effectiveFilter === 'exclude' && r.currentStatus !== 'exclude') return false;
        if (effectiveFilter === 'pending' && r.currentStatus !== 'pending') return false;
        return matches(query, r.title, r.pmid, r.currentReason, r.agentReason, r.journal);
    });

    return (
        <Box>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center', mb: 2 }}>
                <ToggleButtonGroup
                    size="small"
                    exclusive
                    value={effectiveFilter}
                    onChange={(_, v) => {
                        if (v) {
                            setFilter(v);
                            setShown(DECISIONS_PAGE);
                        }
                    }}
                    sx={{
                        '& .MuiToggleButton-root': {
                            textTransform: 'none',
                            fontSize: TYPE.meta,
                            fontWeight: 500,
                            px: 1.5,
                            fontVariantNumeric: 'tabular-nums',
                        },
                        '& .Mui-selected': {
                            backgroundColor: 'rgba(0, 119, 182, 0.1) !important',
                            color: 'primary.dark',
                            fontWeight: 600,
                        },
                    }}
                >
                    <ToggleButton value="all">All ({formatCount(rows.length)})</ToggleButton>
                    {needsLookCount > 0 && (
                        <ToggleButton value="needs_look">Needs a look ({formatCount(needsLookCount)})</ToggleButton>
                    )}
                    {includedCount > 0 && (
                        <ToggleButton value="include">Included ({formatCount(includedCount)})</ToggleButton>
                    )}
                    {excludedCount > 0 && (
                        <ToggleButton value="exclude">Excluded ({formatCount(excludedCount)})</ToggleButton>
                    )}
                    {pendingCount > 0 && (
                        <ToggleButton value="pending">Pending ({formatCount(pendingCount)})</ToggleButton>
                    )}
                    {overriddenCount > 0 && (
                        <ToggleButton value="overridden">Overridden ({formatCount(overriddenCount)})</ToggleButton>
                    )}
                </ToggleButtonGroup>

                <TextField
                    size="small"
                    placeholder="Search title, PMID, or reason"
                    value={query}
                    onChange={(e) => {
                        setQuery(e.target.value);
                        setShown(DECISIONS_PAGE);
                    }}
                    InputProps={{
                        startAdornment: (
                            <InputAdornment position="start">
                                <Search sx={{ fontSize: '1.05rem', color: 'text.secondary' }} />
                            </InputAdornment>
                        ),
                        sx: { fontSize: TYPE.meta },
                    }}
                    sx={{ flexGrow: 1, minWidth: 220 }}
                />

                {filtered.length > 0 && (
                    <Typography
                        sx={{
                            fontSize: TYPE.meta,
                            color: 'text.secondary',
                            fontVariantNumeric: 'tabular-nums',
                            whiteSpace: 'nowrap',
                        }}
                    >
                        Showing {formatCount(Math.min(shown, filtered.length))} of {formatCount(filtered.length)}
                    </Typography>
                )}
            </Box>

            <Box
                sx={{
                    border: filtered.length ? '1px solid' : 'none',
                    borderColor: 'divider',
                    borderRadius: 1.5,
                    overflow: 'hidden',
                }}
            >
                {filtered.slice(0, shown).map((row, idx) => (
                    <Accordion
                        key={row.id}
                        disableGutters
                        elevation={0}
                        square
                        sx={{
                            borderTop: idx > 0 ? '1px solid' : 'none',
                            borderColor: 'divider',
                            '&:before': { display: 'none' },
                        }}
                    >
                        <AccordionSummary
                            expandIcon={<ExpandMore sx={{ color: 'text.secondary' }} />}
                            sx={{
                                px: 2,
                                py: 0.5,
                                ...TRANSITION_BG,
                                '&:hover': { backgroundColor: '#f8fafc' },
                                '& .MuiAccordionSummary-content': { my: 1 },
                            }}
                        >
                            <Box
                                sx={{
                                    display: 'flex',
                                    gap: 1.5,
                                    alignItems: 'center',
                                    width: '100%',
                                    pr: 1,
                                    flexWrap: { xs: 'wrap', md: 'nowrap' },
                                }}
                            >
                                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                                    <Box
                                        sx={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: 1,
                                            flexWrap: 'wrap',
                                            mb: 0.4,
                                        }}
                                    >
                                        {/* Lead with the current decision */}
                                        <StatusCell status={row.currentStatus} reason={row.currentReason} />
                                        {row.originalLabel && (
                                            <Typography sx={{ fontSize: TYPE.meta, color: 'text.secondary' }}>
                                                {row.originalLabel}
                                            </Typography>
                                        )}
                                        {row.override ? (
                                            <ChangedInCompose
                                                kind="study"
                                                from={row.override.from}
                                                to={row.override.to}
                                                record={row.override.record}
                                                recordsReadable={recordsReadable}
                                            />
                                        ) : row.agreedRecord ? (
                                            <AgreedMark record={row.agreedRecord} currentUserSub={currentUserSub} />
                                        ) : (
                                            <Typography sx={{ fontSize: TYPE.meta, color: 'text.secondary' }}>
                                                Decided by {row.decidedBy}
                                            </Typography>
                                        )}
                                    </Box>

                                    <Typography
                                        sx={{
                                            fontSize: TYPE.body,
                                            fontWeight: 500,
                                            color: 'text.primary',
                                            lineHeight: 1.4,
                                        }}
                                    >
                                        {row.title}
                                        {row.year ? (
                                            <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400 }}>
                                                {' '}
                                                ({row.year})
                                            </Box>
                                        ) : null}
                                    </Typography>
                                    {row.journal && (
                                        <Typography sx={{ fontSize: TYPE.meta, color: 'text.secondary', mt: 0.15 }}>
                                            {row.journal}
                                        </Typography>
                                    )}
                                </Box>

                                {/* Unclear / failed criteria tags + inline Agree / Override actions */}
                                <Box
                                    sx={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 0.75,
                                        flexWrap: 'wrap',
                                        flexShrink: 0,
                                    }}
                                >
                                    {!row.override &&
                                        row.failed.map((c) => <CriterionCode key={c} code={c} tone="error" />)}
                                    {row.unclear.map((c) => (
                                        <CriterionCode key={c} code={`${c}?`} tone="warning" />
                                    ))}
                                    {canEdit && row.stubId && (
                                        <Box
                                            sx={{ display: 'inline-flex', gap: 0.5, ml: 0.5 }}
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            {!row.override && (
                                                <Button
                                                    size="small"
                                                    variant={row.agreedRecord ? 'contained' : 'text'}
                                                    color={row.agreedRecord ? 'success' : 'inherit'}
                                                    disableElevation
                                                    disabled={!!row.agreedRecord}
                                                    onClick={() => onAgree(row)}
                                                    sx={{
                                                        textTransform: 'none',
                                                        fontSize: TYPE.meta,
                                                        minWidth: 0,
                                                        px: 1,
                                                        py: 0.25,
                                                        color: row.agreedRecord ? undefined : 'text.secondary',
                                                    }}
                                                >
                                                    {row.agreedRecord ? 'Agreed' : 'Agree'}
                                                </Button>
                                            )}
                                            <Button
                                                size="small"
                                                variant="outlined"
                                                startIcon={<EditOutlined sx={{ fontSize: '0.85rem !important' }} />}
                                                onClick={() => onOverrideClick(row)}
                                                sx={{
                                                    textTransform: 'none',
                                                    fontSize: TYPE.meta,
                                                    minWidth: 0,
                                                    px: 1,
                                                    py: 0.25,
                                                }}
                                            >
                                                Override…
                                            </Button>
                                        </Box>
                                    )}
                                </Box>
                            </Box>
                        </AccordionSummary>
                        <AccordionDetails
                            sx={{
                                backgroundColor: '#fafbfc',
                                borderTop: '1px solid',
                                borderColor: 'divider',
                                px: 2.5,
                                py: 2,
                            }}
                        >
                            {/* When overridden: show the user's override reason first, with agent's rationale collapsed beneath */}
                            {row.override ? (
                                <Stack spacing={1.5}>
                                    <Box>
                                        <Typography
                                            sx={{
                                                fontSize: TYPE.meta,
                                                fontWeight: 600,
                                                color: 'text.primary',
                                                mb: 0.5,
                                            }}
                                        >
                                            Current decision
                                        </Typography>
                                        <Typography
                                            sx={{ fontSize: TYPE.body, color: 'text.primary', lineHeight: 1.5 }}
                                        >
                                            {row.override.record?.note ||
                                                (row.currentStatus === 'exclude' && row.currentReason
                                                    ? `Excluded: ${row.currentReason}`
                                                    : row.override.to)}
                                        </Typography>
                                    </Box>
                                    {(row.agentReason || row.agentQuotes.length > 0) && (
                                        <Box
                                            component="details"
                                            sx={{
                                                borderTop: '1px solid',
                                                borderColor: 'divider',
                                                pt: 1.25,
                                                '& summary': {
                                                    cursor: 'pointer',
                                                    fontSize: TYPE.meta,
                                                    fontWeight: 500,
                                                    color: 'primary.main',
                                                    userSelect: 'none',
                                                },
                                            }}
                                        >
                                            <summary>
                                                Agent's original rationale ({row.originalLabel || row.override.from})
                                            </summary>
                                            <Box sx={{ mt: 1 }}>
                                                {row.agentReason && (
                                                    <Typography
                                                        sx={{
                                                            fontSize: TYPE.body,
                                                            color: 'text.secondary',
                                                            lineHeight: 1.55,
                                                            maxWidth: '72ch',
                                                        }}
                                                    >
                                                        {row.agentReason}
                                                    </Typography>
                                                )}
                                                <Quotes quotes={row.agentQuotes} />
                                            </Box>
                                        </Box>
                                    )}
                                </Stack>
                            ) : (
                                <>
                                    {row.agentReason ? (
                                        <Typography
                                            sx={{
                                                fontSize: TYPE.body,
                                                color: 'text.primary',
                                                lineHeight: 1.55,
                                                maxWidth: '72ch',
                                            }}
                                        >
                                            {row.agentReason}
                                        </Typography>
                                    ) : row.currentReason ? (
                                        <Typography
                                            sx={{ fontSize: TYPE.body, color: 'text.primary', lineHeight: 1.5 }}
                                        >
                                            Exclusion tag: {row.currentReason}
                                        </Typography>
                                    ) : row.abstractText ? (
                                        <Typography
                                            sx={{
                                                fontSize: TYPE.meta,
                                                color: 'text.secondary',
                                                lineHeight: 1.55,
                                                maxWidth: '72ch',
                                            }}
                                        >
                                            {row.abstractText.length > 360
                                                ? `${row.abstractText.slice(0, 360)}…`
                                                : row.abstractText}
                                        </Typography>
                                    ) : null}
                                    <Quotes quotes={row.agentQuotes} />
                                </>
                            )}
                            {row.pmid && (
                                <Box sx={{ mt: 1.5 }}>
                                    <PubMedLink pmid={row.pmid} />
                                </Box>
                            )}
                        </AccordionDetails>
                    </Accordion>
                ))}
            </Box>

            {filtered.length > shown && (
                <Box sx={{ mt: 2, display: 'flex', justifyContent: 'center' }}>
                    <Button
                        variant="outlined"
                        size="small"
                        onClick={() => setShown((n) => n + DECISIONS_PAGE)}
                        sx={{ textTransform: 'none', fontSize: TYPE.meta, fontWeight: 500 }}
                    >
                        Show more ({formatCount(filtered.length - shown)} remaining)
                    </Button>
                </Box>
            )}
            {!filtered.length && (
                <Typography sx={{ fontSize: TYPE.body, color: 'text.secondary', py: 3, textAlign: 'center' }}>
                    No matching decisions.
                </Typography>
            )}
        </Box>
    );
};

const SelectionDecisionsList = ({
    review,
    rows,
    initialShow = 'all',
    recordsReadable,
    canEdit,
    currentUserSub,
    onAgree,
    onOverrideClick,
}: {
    review: ISynthesizerReview;
    rows: IUnifiedSelectionRow[];
    initialShow?: 'all' | 'used' | 'overridden';
    recordsReadable: boolean;
    canEdit: boolean;
    currentUserSub?: string;
    onAgree: (row: IUnifiedSelectionRow) => void;
    onOverrideClick: (row: IUnifiedSelectionRow) => void;
}) => {
    const [target, setTarget] = useState(review.targets[0]?.name || '');
    const [show, setShow] = useState<'all' | 'used' | 'overridden'>(initialShow);
    const [shown, setShown] = useState(DECISIONS_PAGE);

    const targetRows = useMemo(() => rows.filter((r) => r.target === target), [rows, target]);
    const usedCount = useMemo(() => targetRows.filter((r) => r.currentUsed).length, [targetRows]);
    const overriddenCount = useMemo(() => targetRows.filter((r) => !!r.override).length, [targetRows]);

    const effectiveShow = show === 'overridden' && !overriddenCount ? 'all' : show;

    const byStudy = useMemo(() => {
        const groups = new Map<string, IUnifiedSelectionRow[]>();
        targetRows
            .filter((r) => effectiveShow === 'all' || (effectiveShow === 'used' ? r.currentUsed : !!r.override))
            .forEach((r) => groups.set(r.pmid, [...(groups.get(r.pmid) || []), r]));
        return [...groups.entries()];
    }, [targetRows, effectiveShow]);

    const description = review.targets.find((t) => t.name === target)?.description;

    return (
        <Box>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center', mb: 2 }}>
                <TextField
                    select
                    size="small"
                    label="Meta-analysis"
                    value={target}
                    onChange={(e) => {
                        setTarget(e.target.value);
                        setShown(DECISIONS_PAGE);
                    }}
                    sx={{ minWidth: 220 }}
                    InputProps={{ sx: { fontSize: TYPE.meta } }}
                    InputLabelProps={{ sx: { fontSize: TYPE.meta } }}
                >
                    {review.targets.map((t) => (
                        <MenuItem key={t.name} value={t.name} sx={{ fontSize: TYPE.meta }}>
                            {t.name}
                        </MenuItem>
                    ))}
                </TextField>

                <ToggleButtonGroup
                    size="small"
                    exclusive
                    value={effectiveShow}
                    onChange={(_, v) => {
                        if (v) {
                            setShow(v);
                            setShown(DECISIONS_PAGE);
                        }
                    }}
                    sx={{
                        '& .MuiToggleButton-root': {
                            textTransform: 'none',
                            fontSize: TYPE.meta,
                            fontWeight: 500,
                            px: 1.5,
                        },
                        '& .Mui-selected': {
                            backgroundColor: 'rgba(0, 119, 182, 0.1) !important',
                            color: 'primary.dark',
                            fontWeight: 600,
                        },
                    }}
                >
                    <ToggleButton value="all">All analyses ({formatCount(targetRows.length)})</ToggleButton>
                    <ToggleButton value="used">Used ({formatCount(usedCount)})</ToggleButton>
                    {overriddenCount > 0 && (
                        <ToggleButton value="overridden">Overridden ({formatCount(overriddenCount)})</ToggleButton>
                    )}
                </ToggleButtonGroup>

                <Typography
                    sx={{
                        fontSize: TYPE.meta,
                        color: 'text.secondary',
                        fontVariantNumeric: 'tabular-nums',
                        ml: { sm: 'auto' },
                    }}
                >
                    {formatCount(byStudy.length)} {byStudy.length === 1 ? 'study' : 'studies'}
                </Typography>
            </Box>

            {description && (
                <Typography
                    sx={{ fontSize: TYPE.body, color: 'text.secondary', lineHeight: 1.5, maxWidth: '70ch', mb: 2 }}
                >
                    {description}
                </Typography>
            )}

            <CriteriaTable
                criteria={{ ...review.criteria.selection_global, ...(review.criteria.selection_targets[target] || {}) }}
            />

            <Box
                sx={{
                    border: byStudy.length ? '1px solid' : 'none',
                    borderColor: 'divider',
                    borderRadius: 1.5,
                    overflow: 'hidden',
                }}
            >
                {byStudy.slice(0, shown).map(([pmid, analyses], idx) => {
                    const nUsed = analyses.filter((a) => a.currentUsed).length;
                    const nOverridden = analyses.filter((a) => !!a.override).length;
                    return (
                        <Accordion
                            key={pmid}
                            disableGutters
                            elevation={0}
                            square
                            sx={{
                                borderTop: idx > 0 ? '1px solid' : 'none',
                                borderColor: 'divider',
                                '&:before': { display: 'none' },
                            }}
                        >
                            <AccordionSummary
                                expandIcon={<ExpandMore sx={{ color: 'text.secondary' }} />}
                                sx={{
                                    px: 2,
                                    py: 0.5,
                                    ...TRANSITION_BG,
                                    '&:hover': { backgroundColor: '#f8fafc' },
                                    '& .MuiAccordionSummary-content': { my: 1 },
                                }}
                            >
                                <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', width: '100%', pr: 1 }}>
                                    <Box
                                        component="span"
                                        sx={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            px: 1,
                                            py: 0.3,
                                            borderRadius: 1,
                                            backgroundColor: nUsed > 0 ? 'rgba(76, 175, 80, 0.12)' : '#f1f5f9',
                                            color: nUsed > 0 ? '#2e7d32' : '#475569',
                                            fontSize: TYPE.meta,
                                            fontWeight: 600,
                                            fontVariantNumeric: 'tabular-nums',
                                            minWidth: 72,
                                            flexShrink: 0,
                                        }}
                                    >
                                        {nUsed} of {analyses.length}
                                    </Box>
                                    <Typography sx={{ fontSize: TYPE.body, fontWeight: 500, color: 'text.primary' }}>
                                        {review.studies[pmid] || `PMID ${pmid}`}
                                    </Typography>
                                    {nOverridden > 0 && (
                                        <Typography
                                            sx={{
                                                fontSize: TYPE.meta,
                                                color: 'warning.dark',
                                                ml: 'auto',
                                                flexShrink: 0,
                                            }}
                                        >
                                            {nOverridden} overridden
                                        </Typography>
                                    )}
                                </Box>
                            </AccordionSummary>
                            <AccordionDetails
                                sx={{
                                    backgroundColor: '#fafbfc',
                                    borderTop: '1px solid',
                                    borderColor: 'divider',
                                    px: 2.5,
                                    py: 2,
                                }}
                            >
                                <Stack
                                    spacing={2}
                                    divider={<Box sx={{ borderBottom: '1px solid', borderColor: 'divider' }} />}
                                >
                                    {analyses.map((a) => (
                                        <Box key={a.key}>
                                            <Box
                                                sx={{
                                                    display: 'flex',
                                                    gap: 1,
                                                    alignItems: 'center',
                                                    flexWrap: 'wrap',
                                                    justifyContent: 'space-between',
                                                }}
                                            >
                                                <Box
                                                    sx={{
                                                        display: 'flex',
                                                        gap: 1,
                                                        alignItems: 'center',
                                                        flexWrap: 'wrap',
                                                    }}
                                                >
                                                    {/* Lead with current analysis state */}
                                                    <StatusCell status={a.currentUsed ? 'used' : 'not_used'} />
                                                    <Typography
                                                        sx={{
                                                            fontSize: TYPE.body,
                                                            fontWeight: 600,
                                                            color: 'text.primary',
                                                        }}
                                                    >
                                                        {a.analysis}
                                                    </Typography>
                                                    {a.originalLabel && (
                                                        <Typography
                                                            sx={{ fontSize: TYPE.meta, color: 'text.secondary' }}
                                                        >
                                                            {a.originalLabel}
                                                        </Typography>
                                                    )}
                                                    {a.override ? (
                                                        <ChangedInCompose
                                                            kind="analysis"
                                                            from={a.override.from}
                                                            to={a.override.to}
                                                            record={a.override.record}
                                                            recordsReadable={recordsReadable}
                                                        />
                                                    ) : a.agreedRecord ? (
                                                        <AgreedMark
                                                            record={a.agreedRecord}
                                                            currentUserSub={currentUserSub}
                                                        />
                                                    ) : null}
                                                    {!a.override &&
                                                        a.failed.map((c) => (
                                                            <CriterionCode key={c} code={c} tone="error" />
                                                        ))}
                                                </Box>
                                                {canEdit && a.analysisId && (
                                                    <Box sx={{ display: 'inline-flex', gap: 0.5 }}>
                                                        {!a.override && (
                                                            <Button
                                                                size="small"
                                                                variant={a.agreedRecord ? 'contained' : 'text'}
                                                                color={a.agreedRecord ? 'success' : 'inherit'}
                                                                disableElevation
                                                                disabled={!!a.agreedRecord}
                                                                onClick={() => onAgree(a)}
                                                                sx={{
                                                                    textTransform: 'none',
                                                                    fontSize: TYPE.meta,
                                                                    minWidth: 0,
                                                                    px: 1,
                                                                    py: 0.25,
                                                                    color: a.agreedRecord
                                                                        ? undefined
                                                                        : 'text.secondary',
                                                                }}
                                                            >
                                                                {a.agreedRecord ? 'Agreed' : 'Agree'}
                                                            </Button>
                                                        )}
                                                        <Button
                                                            size="small"
                                                            variant="outlined"
                                                            startIcon={
                                                                <EditOutlined sx={{ fontSize: '0.85rem !important' }} />
                                                            }
                                                            onClick={() => onOverrideClick(a)}
                                                            sx={{
                                                                textTransform: 'none',
                                                                fontSize: TYPE.meta,
                                                                minWidth: 0,
                                                                px: 1,
                                                                py: 0.25,
                                                            }}
                                                        >
                                                            Override…
                                                        </Button>
                                                    </Box>
                                                )}
                                            </Box>

                                            {a.override ? (
                                                <Stack spacing={1} sx={{ mt: 1 }}>
                                                    {a.override.record?.note && (
                                                        <Typography sx={{ fontSize: TYPE.body, color: 'text.primary' }}>
                                                            {a.override.record.note}
                                                        </Typography>
                                                    )}
                                                    {(a.agentReason || a.agentQuotes.length > 0) && (
                                                        <Box
                                                            component="details"
                                                            sx={{
                                                                '& summary': {
                                                                    cursor: 'pointer',
                                                                    fontSize: TYPE.meta,
                                                                    fontWeight: 500,
                                                                    color: 'primary.main',
                                                                    userSelect: 'none',
                                                                },
                                                            }}
                                                        >
                                                            <summary>
                                                                Agent's original rationale ({a.originalLabel})
                                                            </summary>
                                                            <Box sx={{ mt: 0.75 }}>
                                                                {a.agentReason && (
                                                                    <Typography
                                                                        sx={{
                                                                            fontSize: TYPE.body,
                                                                            color: 'text.secondary',
                                                                            lineHeight: 1.5,
                                                                            maxWidth: '72ch',
                                                                        }}
                                                                    >
                                                                        {a.agentReason}
                                                                    </Typography>
                                                                )}
                                                                <Quotes quotes={a.agentQuotes} />
                                                            </Box>
                                                        </Box>
                                                    )}
                                                </Stack>
                                            ) : (
                                                <>
                                                    {a.agentReason && (
                                                        <Typography
                                                            sx={{
                                                                fontSize: TYPE.body,
                                                                color: 'text.primary',
                                                                lineHeight: 1.5,
                                                                maxWidth: '72ch',
                                                                mt: 1,
                                                            }}
                                                        >
                                                            {a.agentReason}
                                                        </Typography>
                                                    )}
                                                    <Quotes quotes={a.agentQuotes} />
                                                </>
                                            )}
                                        </Box>
                                    ))}
                                </Stack>
                                <Box sx={{ mt: 2 }}>
                                    <PubMedLink pmid={pmid} />
                                </Box>
                            </AccordionDetails>
                        </Accordion>
                    );
                })}
            </Box>

            {byStudy.length > shown && (
                <Box sx={{ mt: 2, display: 'flex', justifyContent: 'center' }}>
                    <Button
                        variant="outlined"
                        size="small"
                        onClick={() => setShown((n) => n + DECISIONS_PAGE)}
                        sx={{ textTransform: 'none', fontSize: TYPE.meta, fontWeight: 500 }}
                    >
                        Show more ({formatCount(byStudy.length - shown)} remaining)
                    </Button>
                </Box>
            )}

            {!byStudy.length && (
                <Typography sx={{ fontSize: TYPE.body, color: 'text.secondary', py: 3, textAlign: 'center' }}>
                    No matching analyses.
                </Typography>
            )}
        </Box>
    );
};

const ProjectReview = () => {
    const { user } = useAuth0();
    const queryClient = useQueryClient();
    const { enqueueSnackbar } = useSnackbar();

    const projectId = useProjectId();
    const projectOwner = useProjectUser();
    const canEdit = useUserCanEdit(projectOwner || undefined);
    const review = useProjectSynthesizerReview();
    const origin = useProjectOrigin();
    const managed = useProjectManaged();
    const columns = useProjectCurationColumns();
    const isPrisma = useProjectCurationIsPrisma();
    const prismaConfig = useProjectCurationPrismaConfig();
    const exclusionTags = useProjectCurationExclusionTags();
    const curationImports = useProjectCurationImports();
    const studysetId = useProjectExtractionStudysetId();
    const annotationId = useProjectExtractionAnnotationId();
    const projectAnalysisType = useProjectAnalysisType();
    const metaAnalysesTabEnabled = useProjectMetaAnalysisCanEdit();
    const projectMetaAnalyses = useProjectMetaAnalyses() || [];

    const updateCurationColumns = useUpdateCurationColumns();
    const setAllowEditMetaAnalyses = useAllowEditMetaAnalyses();

    const curationSummary = useGetCurationSummary();
    const extractionSummary = useGetExtractionSummary(projectId);

    // Fetch project meta-analyses for compact summary cards
    const metaAnalysisIds = useMemo(() => {
        if (!projectMetaAnalyses.length) return [];
        if (typeof projectMetaAnalyses[0] === 'string') return projectMetaAnalyses as string[];
        return (projectMetaAnalyses as MetaAnalysisReturn[]).map((ma) => ma.id).filter((id): id is string => !!id);
    }, [projectMetaAnalyses]);
    const { data: metaAnalyses = [] } = useGetMetaAnalysesByIds(metaAnalysisIds);

    // Fetch studyset (for board-vs-studyset sync warning) & annotation (for analysis selection live state)
    const { data: studyset } = useGetStudysetNonNestedById(studysetId);
    const { data: annotation } = useGetAnnotationById(annotationId || undefined);
    const { mutateAsync: ingest } = useIngest();
    const { mutateAsync: updateStudyset } = useUpdateStudyset();
    const { mutate: updateAnnotation } = useUpdateAnnotationByAnnotationAndAnalysisIds(annotationId);

    const canReadRecords = !!projectId && !!user?.sub && user.sub === projectOwner;
    const { byKey: recordsByKey } = useDecisionEditRecords(projectId, canReadRecords);

    // Disclosure states (all collapsed by default so the overview stays crisp)
    const [includedOpen, setIncludedOpen] = useState(false);
    const [decisionsOpen, setDecisionsOpen] = useState(false);
    const [methodOpen, setMethodOpen] = useState(false);

    // Stage & filter jump state inside Decisions disclosure
    const [stage, setStage] = useState<'abstract' | 'fulltext' | 'selection'>('abstract');
    const [jumpFilter, setJumpFilter] = useState<string>('all');
    const [includedQuery, setIncludedQuery] = useState('');
    const [includedShown, setIncludedShown] = useState(STUDIES_PAGE);
    const [copiedQuery, setCopiedQuery] = useState(false);
    const [syncingStudyset, setSyncingStudyset] = useState(false);

    // Active override dialogs
    const [studyOverrideTarget, setStudyOverrideTarget] = useState<IUnifiedScreeningRow | null>(null);
    const [analysisOverrideTarget, setAnalysisOverrideTarget] = useState<IUnifiedSelectionRow | null>(null);

    const labels = useMemo(() => exclusionLabels(prismaConfig, exclusionTags), [prismaConfig, exclusionTags]);

    // Compute Synthesizer changes against live Compose board & annotation
    const reviewChanges = useMemo(() => {
        if (!review) {
            return {
                abstract: new Map<string, IReviewChange>(),
                fulltext: new Map<string, IReviewChange>(),
                selection: new Map<string, IReviewChange>(),
            };
        }
        const byPmid = new Map<string, IStudyPlacement>();
        placements(columns, labels).forEach(({ pmid, placement }) => {
            if (pmid) byPmid.set(pmid, placement);
        });
        const notes = (annotation as { notes?: IAnnotationNote[] } | undefined)?.notes;
        return {
            abstract: screeningChanges(review.stages.abstract.decisions, 'abstract', byPmid, recordsByKey),
            fulltext: screeningChanges(review.stages.fulltext.decisions, 'fulltext', byPmid, recordsByKey),
            selection: selectionChanges(review.selections, notes, review.studies, recordsByKey),
        };
    }, [review, columns, labels, annotation, recordsByKey]);

    // Live study selection funnel
    const funnel = useMemo(
        () =>
            buildStudySelectionFunnel({
                review,
                columns,
                isPrisma,
                prismaConfig,
                exclusionTags,
                abstractChanges: reviewChanges.abstract,
                fulltextChanges: reviewChanges.fulltext,
            }),
        [review, columns, isPrisma, prismaConfig, exclusionTags, reviewChanges.abstract, reviewChanges.fulltext]
    );

    // Included studies list (live board last column first, fallback to review.studies)
    const includedStubs: ICurationStubStudy[] = useMemo(() => {
        if (columns && columns.length > 0) {
            return columns[columns.length - 1]?.stubStudies ?? [];
        }
        return [];
    }, [columns]);

    const includedStudyItems = useMemo(() => {
        if (includedStubs.length > 0) {
            return includedStubs.map((s) => ({
                id: s.id,
                pmid: s.pmid || null,
                title: s.title || (s.pmid ? `PMID ${s.pmid}` : 'Untitled study'),
                year: s.articleYear || null,
                journal: s.journal || null,
                authors: s.authors || null,
            }));
        }
        if (review) {
            return Object.entries(review.studies).map(([pmid, title]) => ({
                id: pmid,
                pmid,
                title: title || `PMID ${pmid}`,
                year: null,
                journal: null,
                authors: null,
            }));
        }
        return [];
    }, [includedStubs, review]);

    const filteredIncluded = useMemo(
        () =>
            includedStudyItems.filter((s) =>
                matches(includedQuery, s.title, s.pmid, s.journal, s.authors, s.year?.toString())
            ),
        [includedStudyItems, includedQuery]
    );

    // Board vs studyset sync check
    const studysetSync = useMemo(
        () =>
            computeStudysetSync({
                includedStubs,
                studysetStudies: studyset?.studyset_studies,
            }),
        [includedStubs, studyset?.studyset_studies]
    );

    // Unified screening rows per stage (agent OR manual PRISMA OR manual Simple)
    const abstractRows = useMemo(() => {
        if (review) {
            return buildAgentScreeningRows({
                decisions: review.stages.abstract.decisions,
                stage: 'abstract',
                columns,
                prismaConfig,
                exclusionTags,
                changes: reviewChanges.abstract,
                recordsByKey,
                currentUserSub: user?.sub,
            });
        }
        if (columns && columns.length >= 2) {
            return buildManualScreeningRows({
                columns,
                isPrisma,
                stageIndex: isPrisma ? PRISMA_STAGE_INDEX.abstract : 0,
                prismaConfig,
                exclusionTags,
                recordsByKey,
                currentUserSub: user?.sub,
            });
        }
        return [];
    }, [review, columns, isPrisma, prismaConfig, exclusionTags, reviewChanges.abstract, recordsByKey, user?.sub]);

    const fulltextRows = useMemo(() => {
        if (review) {
            return buildAgentScreeningRows({
                decisions: review.stages.fulltext.decisions,
                stage: 'fulltext',
                columns,
                prismaConfig,
                exclusionTags,
                changes: reviewChanges.fulltext,
                recordsByKey,
                currentUserSub: user?.sub,
            });
        }
        if (columns && columns.length >= 4 && isPrisma) {
            return buildManualScreeningRows({
                columns,
                isPrisma: true,
                stageIndex: PRISMA_STAGE_INDEX.fulltext,
                prismaConfig,
                exclusionTags,
                recordsByKey,
                currentUserSub: user?.sub,
            });
        }
        return [];
    }, [review, columns, isPrisma, prismaConfig, exclusionTags, reviewChanges.fulltext, recordsByKey, user?.sub]);

    const selectionRows = useMemo(() => {
        if (!review) return [];
        const notes = (annotation as { notes?: IAnnotationNote[] } | undefined)?.notes;
        return buildSelectionRows({
            selections: review.selections,
            studyNames: review.studies,
            notes,
            changes: reviewChanges.selection,
            recordsByKey,
        });
    }, [review, annotation, reviewChanges.selection, recordsByKey]);

    const totalDecisions = abstractRows.length + fulltextRows.length + selectionRows.length;
    const totalNeedsLook =
        abstractRows.filter((r) => r.needsLook).length + fulltextRows.filter((r) => r.needsLook).length;
    const totalOverridden =
        abstractRows.filter((r) => !!r.override).length +
        fulltextRows.filter((r) => !!r.override).length +
        selectionRows.filter((r) => !!r.override).length;

    // One-click studyset sync (reusing ExtractionOutOfSync's canonical logic)
    const handleSyncStudyset = async () => {
        if (!studysetId || !annotationId || !studyset) return;
        setSyncingStudyset(true);
        try {
            const studysetStudies = studyset.studyset_studies ?? [];
            const stubToStudyId = new Map<string, string>();
            const studiesInStudyset = new Set<string>();
            studysetStudies.forEach((assoc) => {
                if (assoc.id) studiesInStudyset.add(assoc.id);
                if (assoc.curation_stub_uuid && assoc.id) {
                    stubToStudyId.set(assoc.curation_stub_uuid, assoc.id);
                }
            });

            const existingStubPayload = includedStubs
                .filter((stub) => stubToStudyId.has(stub.id))
                .map((stub) => ({
                    id: stubToStudyId.get(stub.id) as string,
                    curation_stub_uuid: stub.id,
                }));

            const stubsNeedingIngest = includedStubs.filter((stub) => !stubToStudyId.has(stub.id));
            const stubsToBaseStudies: Array<
                Pick<
                    BaseStudy,
                    'name' | 'doi' | 'pmid' | 'pmcid' | 'year' | 'description' | 'publication' | 'authors' | 'level'
                >
            > = stubsNeedingIngest.map((stub) => {
                const year = Number(stub.articleYear);
                return {
                    name: stub.title,
                    doi: stub.doi || undefined,
                    pmid: stub.pmid || undefined,
                    pmcid: stub.pmcid || undefined,
                    year: Number.isNaN(year) ? undefined : year,
                    description: stub.abstractText,
                    publication: stub.journal,
                    authors: stub.authors,
                    level: 'group',
                };
            });

            const returnedBaseStudies = stubsToBaseStudies.length
                ? ((await ingest(stubsToBaseStudies)).data as Array<BaseStudyReturnInfo>)
                : [];
            const newStubPayload = mapStubsToStudysetPayload(
                stubsNeedingIngest,
                returnedBaseStudies,
                studiesInStudyset,
                projectAnalysisType === EAnalysisType.IBMA ? SearchDataType.IMAGE : SearchDataType.COORDINATE
            );

            const updated = await updateStudyset({
                studysetId,
                studyset: { studies: [...existingStubPayload, ...newStubPayload] },
            });
            await queryClient.invalidateQueries({ queryKey: studysetQueries.all() });
            queryClient.invalidateQueries({ queryKey: annotationQueries.all() });
            enqueueSnackbar('Studyset updated to match curation.', { variant: 'success' });
            if (updated.data.studies && updated.data.studies.length === 0) {
                setAllowEditMetaAnalyses(false);
            }
        } catch (err) {
            console.error(err);
            enqueueSnackbar('Could not update studyset.', { variant: 'error' });
        } finally {
            setSyncingStudyset(false);
        }
    };

    // Inline Agree on a study decision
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

    // Inline Override submit on a study decision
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
            // DecisionEditRecorder will record once the debounced board save completes, attaching this note.
            setPendingDecisionNote(keys, note);
        } else {
            // Manual projects record explicit Review-tab overrides directly.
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
        enqueueSnackbar('Study decision updated.', { variant: 'success' });
    };

    // Inline Agree on an analysis selection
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

    // Inline Override submit on an analysis selection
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
            setPendingDecisionNote(keys, note);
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
        enqueueSnackbar('Analysis selection updated.', { variant: 'success' });
    };

    const handleCopyQuery = () => {
        if (!review?.search.query) return;
        navigator.clipboard?.writeText(review.search.query).catch(() => {});
        setCopiedQuery(true);
        window.setTimeout(() => setCopiedQuery(false), 1800);
    };

    // Helper for quick jump buttons into the collapsed Decisions disclosure
    const openDecisionsWithFilter = (targetStage: 'abstract' | 'fulltext' | 'selection', filter: string) => {
        setStage(targetStage);
        setJumpFilter(filter);
        setDecisionsOpen(true);
    };

    // Build studyset sync message
    const studysetSyncMessage = useMemo(() => {
        const parts: string[] = [];
        if (studysetSync.excludedStillInStudyset > 0) {
            const n = studysetSync.excludedStillInStudyset;
            parts.push(`${formatCount(n)} excluded ${n === 1 ? 'study is' : 'studies are'} still in the studyset`);
        }
        if (studysetSync.includedNotInStudyset > 0) {
            const n = studysetSync.includedNotInStudyset;
            parts.push(`${formatCount(n)} included ${n === 1 ? 'study is' : 'studies are'} not in the studyset yet`);
        }
        return parts.length ? `${parts.join(', and ')}.` : '';
    }, [studysetSync]);

    // Meta-analysis per-target study/analysis counts from Synthesizer review when available
    const targetCounts = useMemo(() => {
        const map = new Map<string, { studies: number; analyses: number }>();
        if (!review) return map;
        for (const t of review.targets) {
            const used = selectionRows.filter((r) => r.target === t.name && r.currentUsed);
            const studyIds = new Set(used.map((r) => r.pmid));
            map.set(t.name, { studies: studyIds.size, analyses: used.length });
        }
        return map;
    }, [review, selectionRows]);

    // Provenance metadata for Method & protocol disclosure
    const sourceLabel = review ? (review.search.source === 'neurostore' ? 'NeuroStore' : 'PubMed') : null;
    const pushed = origin?.pushed_at ? new Date(origin.pushed_at).toLocaleDateString() : null;
    const amendments = origin?.protocol?.amendments;
    const protocolText = origin?.protocol?.version
        ? `Protocol v${origin.protocol.version}${
              amendments ? ` (${amendments} ${amendments === 1 ? 'amendment' : 'amendments'})` : ''
          }`
        : null;
    const dateRange =
        review && (review.search.date_from || review.search.date_to)
            ? `${review.search.date_from || 'Start'} to ${review.search.date_to || 'present'}`
            : null;

    const methodMetadata: { label: string; value: string }[] = review
        ? [
              ...(sourceLabel ? [{ label: 'Study source', value: sourceLabel }] : []),
              ...(origin?.judges?.model ? [{ label: 'Judge model', value: origin.judges.model }] : []),
              ...(protocolText ? [{ label: 'Protocol', value: protocolText }] : []),
              ...(dateRange ? [{ label: 'Date window', value: dateRange }] : []),
              ...(pushed ? [{ label: 'Uploaded', value: pushed }] : []),
          ]
        : [];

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

    return (
        <Stack spacing={3}>
            {/* 1. Studyset sync warning (shown whenever overrides haven't reached the studyset yet) */}
            {studysetSync.isOutOfSync && (
                <Alert
                    severity="warning"
                    data-testid="studyset-sync-warning"
                    action={
                        canEdit ? (
                            <Button
                                color="inherit"
                                size="small"
                                variant="outlined"
                                disabled={syncingStudyset}
                                startIcon={<SyncOutlined sx={{ fontSize: '0.95rem !important' }} />}
                                onClick={handleSyncStudyset}
                                sx={{
                                    textTransform: 'none',
                                    fontSize: TYPE.meta,
                                    fontWeight: 600,
                                    whiteSpace: 'nowrap',
                                }}
                            >
                                {syncingStudyset ? 'Updating…' : 'Update studyset'}
                            </Button>
                        ) : undefined
                    }
                    sx={{ alignItems: 'center', fontSize: TYPE.meta }}
                >
                    {studysetSyncMessage}
                </Alert>
            )}

            {/* 2. Compact Meta-analyses summary band (or project progress strip when none exist yet) */}
            <Box
                sx={{
                    ...SURFACE_SX,
                    borderTop: '3px solid',
                    borderTopColor: 'primary.main',
                    p: { xs: 2.5, md: 3 },
                }}
            >
                <Box
                    sx={{
                        display: 'flex',
                        alignItems: 'baseline',
                        justifyContent: 'space-between',
                        gap: 2,
                        flexWrap: 'wrap',
                        mb: 2,
                    }}
                >
                    <Box>
                        <Typography
                            component="h2"
                            sx={{
                                fontSize: TYPE.heading,
                                fontWeight: 600,
                                letterSpacing: '-0.015em',
                                color: 'text.primary',
                            }}
                        >
                            {metaAnalyses.length > 0 ? 'Meta-analyses' : 'Project status'}
                        </Typography>
                        {review?.objective && (
                            <Typography
                                sx={{
                                    fontSize: TYPE.body,
                                    color: 'text.secondary',
                                    lineHeight: 1.5,
                                    maxWidth: '68ch',
                                    mt: 0.5,
                                }}
                            >
                                {review.objective}
                            </Typography>
                        )}
                    </Box>

                    {projectId && (
                        <Link
                            component={RouterLink}
                            to={
                                metaAnalysesTabEnabled
                                    ? `/projects/${projectId}/meta-analyses`
                                    : `/projects/${projectId}/project`
                            }
                            sx={{
                                fontSize: TYPE.meta,
                                fontWeight: 600,
                                color: 'primary.main',
                                textDecoration: 'none',
                                '&:hover': { textDecoration: 'underline' },
                                whiteSpace: 'nowrap',
                            }}
                        >
                            {metaAnalysesTabEnabled ? 'All meta-analyses' : 'Open workflow'}
                        </Link>
                    )}
                </Box>

                {metaAnalyses.length > 0 ? (
                    <Box
                        sx={{
                            display: 'grid',
                            gridTemplateColumns: {
                                xs: '1fr',
                                sm: 'repeat(2, minmax(0, 1fr))',
                                lg: 'repeat(3, minmax(0, 1fr))',
                            },
                            gap: 2,
                        }}
                    >
                        {metaAnalyses.map((ma) => {
                            const hasResults = (ma.results?.length ?? 0) > 0;
                            const counts = ma.name ? targetCounts.get(ma.name) : undefined;
                            return (
                                <Box
                                    key={ma.id}
                                    sx={{
                                        border: '1px solid',
                                        borderColor: 'divider',
                                        borderRadius: 1.5,
                                        p: 2,
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: 0.75,
                                        backgroundColor: '#fafbfc',
                                    }}
                                >
                                    <Box
                                        sx={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: 1,
                                        }}
                                    >
                                        <Typography
                                            sx={{
                                                fontSize: TYPE.body,
                                                fontWeight: 600,
                                                color: 'text.primary',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis',
                                                whiteSpace: 'nowrap',
                                            }}
                                            title={ma.name || undefined}
                                        >
                                            {ma.name || 'Untitled meta-analysis'}
                                        </Typography>
                                        <StatusCell
                                            status={hasResults ? 'ready' : 'pending'}
                                            labelOverride={hasResults ? 'Results ready' : 'Not run yet'}
                                        />
                                    </Box>
                                    {ma.description && (
                                        <Typography
                                            sx={{
                                                fontSize: TYPE.meta,
                                                color: 'text.secondary',
                                                lineHeight: 1.45,
                                                display: '-webkit-box',
                                                WebkitLineClamp: 2,
                                                WebkitBoxOrient: 'vertical',
                                                overflow: 'hidden',
                                            }}
                                        >
                                            {ma.description}
                                        </Typography>
                                    )}
                                    <Box
                                        sx={{
                                            mt: 'auto',
                                            pt: 1,
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: 1,
                                        }}
                                    >
                                        <Typography
                                            sx={{
                                                fontSize: TYPE.meta,
                                                color: 'text.secondary',
                                                fontVariantNumeric: 'tabular-nums',
                                            }}
                                        >
                                            {counts
                                                ? `${formatCount(counts.studies)} ${counts.studies === 1 ? 'study' : 'studies'} · ${formatCount(counts.analyses)} ${counts.analyses === 1 ? 'analysis' : 'analyses'}`
                                                : hasResults
                                                  ? 'Results ready'
                                                  : 'Not run yet'}
                                        </Typography>
                                        {projectId && ma.id && (
                                            <Link
                                                component={RouterLink}
                                                to={`/projects/${projectId}/meta-analyses/${ma.id}`}
                                                sx={{
                                                    fontSize: TYPE.meta,
                                                    fontWeight: 600,
                                                    color: 'primary.main',
                                                    textDecoration: 'none',
                                                    '&:hover': { textDecoration: 'underline' },
                                                }}
                                            >
                                                {hasResults ? 'View results' : 'Open'}
                                            </Link>
                                        )}
                                    </Box>
                                </Box>
                            );
                        })}
                    </Box>
                ) : (
                    <Box
                        sx={{
                            display: 'grid',
                            gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' },
                            gap: 2,
                            pt: 1.5,
                            borderTop: '1px solid',
                            borderColor: 'divider',
                        }}
                    >
                        <Box>
                            <Typography sx={{ fontSize: TYPE.meta, color: 'text.secondary', mb: 0.25 }}>
                                Curation
                            </Typography>
                            <Typography
                                sx={{
                                    fontSize: TYPE.body,
                                    fontWeight: 600,
                                    color: 'text.primary',
                                    fontVariantNumeric: 'tabular-nums',
                                }}
                            >
                                {funnel.totalRecords > 0
                                    ? `${formatCount(funnel.includedCount)} of ${formatCount(funnel.totalRecords)} included`
                                    : curationSummary.total > 0
                                      ? `${formatCount(curationSummary.included)} of ${formatCount(curationSummary.total)} included`
                                      : 'Not started'}
                            </Typography>
                        </Box>
                        <Box>
                            <Typography sx={{ fontSize: TYPE.meta, color: 'text.secondary', mb: 0.25 }}>
                                Extraction
                            </Typography>
                            <Typography
                                sx={{
                                    fontSize: TYPE.body,
                                    fontWeight: 600,
                                    color: 'text.primary',
                                    fontVariantNumeric: 'tabular-nums',
                                }}
                            >
                                {extractionSummary.total > 0
                                    ? `${formatCount(extractionSummary.completed)} of ${formatCount(extractionSummary.total)} complete`
                                    : studysetId
                                      ? 'Studyset ready'
                                      : 'Not started'}
                            </Typography>
                        </Box>
                        <Box>
                            <Typography sx={{ fontSize: TYPE.meta, color: 'text.secondary', mb: 0.25 }}>
                                Meta-analyses
                            </Typography>
                            <Typography sx={{ fontSize: TYPE.body, fontWeight: 600, color: 'text.primary' }}>
                                {review?.targets.length
                                    ? `${formatCount(review.targets.length)} planned`
                                    : 'None created yet'}
                            </Typography>
                        </Box>
                    </Box>
                )}
            </Box>

            {/* 3. Live Study Selection Funnel (2-column PRISMA or Single-stage Simple) */}
            <Box sx={{ ...SURFACE_SX, p: { xs: 2.5, md: 3 } }}>
                <Box
                    sx={{
                        display: 'flex',
                        alignItems: 'baseline',
                        justifyContent: 'space-between',
                        gap: 1.5,
                        flexWrap: 'wrap',
                        mb: 2,
                    }}
                >
                    <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1.5, flexWrap: 'wrap' }}>
                        <Typography
                            component="h2"
                            sx={{
                                fontSize: TYPE.heading,
                                fontWeight: 600,
                                letterSpacing: '-0.015em',
                                color: 'text.primary',
                            }}
                        >
                            Study selection
                        </Typography>
                        {funnel.workflow !== 'empty' && (
                            <Typography sx={{ fontSize: TYPE.meta, color: 'text.secondary' }}>
                                {funnel.workflow === 'simple' ? 'Single-stage workflow' : 'PRISMA workflow'}
                            </Typography>
                        )}
                    </Box>

                    <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 2, flexWrap: 'wrap' }}>
                        {funnel.overrideCount > 0 && funnel.agentIncludedCount !== undefined && (
                            <Typography
                                data-testid="funnel-override-note"
                                sx={{
                                    fontSize: TYPE.meta,
                                    color: 'warning.dark',
                                    fontWeight: 500,
                                    fontVariantNumeric: 'tabular-nums',
                                }}
                            >
                                Agent: {formatCount(funnel.agentIncludedCount)} included; after{' '}
                                {formatCount(funnel.overrideCount)}{' '}
                                {funnel.overrideCount === 1 ? 'override' : 'overrides'}:{' '}
                                {formatCount(funnel.includedCount)}
                            </Typography>
                        )}
                        {funnel.totalRecords > 0 && (
                            <Typography
                                sx={{
                                    fontSize: TYPE.meta,
                                    color: 'text.secondary',
                                    fontVariantNumeric: 'tabular-nums',
                                }}
                            >
                                {formatCount(funnel.includedCount)} of {formatCount(funnel.totalRecords)} included (
                                {formatPercent(funnel.includedCount, funnel.totalRecords)})
                            </Typography>
                        )}
                    </Box>
                </Box>

                {funnel.stages.length > 0 ? (
                    <Box sx={{ borderTop: '1px solid', borderColor: 'divider' }}>
                        {funnel.stages.map((s, idx) => (
                            <FunnelRow
                                key={s.key}
                                stage={s}
                                totalRecords={funnel.totalRecords}
                                isLast={idx === funnel.stages.length - 1}
                            />
                        ))}
                    </Box>
                ) : (
                    <Typography sx={{ fontSize: TYPE.body, color: 'text.secondary' }}>
                        No studies have been curated yet.{' '}
                        {projectId && (
                            <Link component={RouterLink} to={`/projects/${projectId}/project`}>
                                Start curation on the Project tab
                            </Link>
                        )}
                        .
                    </Typography>
                )}
            </Box>

            {/* 4. Collapsed Disclosure: Included studies */}
            {includedStudyItems.length > 0 && (
                <SectionDisclosure
                    title={`Included studies (${formatCount(includedStudyItems.length)})`}
                    summaryMeta="Click to browse included studies"
                    expanded={includedOpen}
                    onChange={setIncludedOpen}
                    testId="included-studies-disclosure"
                >
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center', mb: 2 }}>
                        <TextField
                            size="small"
                            placeholder="Filter by title, author, journal, or PMID"
                            value={includedQuery}
                            onChange={(e) => {
                                setIncludedQuery(e.target.value);
                                setIncludedShown(STUDIES_PAGE);
                            }}
                            InputProps={{
                                startAdornment: (
                                    <InputAdornment position="start">
                                        <Search sx={{ fontSize: '1.05rem', color: 'text.secondary' }} />
                                    </InputAdornment>
                                ),
                                sx: { fontSize: TYPE.meta },
                            }}
                            sx={{ flexGrow: 1, minWidth: 220 }}
                        />
                        {projectId && (
                            <Link
                                component={RouterLink}
                                to={`/projects/${projectId}/curation`}
                                sx={{ fontSize: TYPE.meta, fontWeight: 500, textDecoration: 'none' }}
                            >
                                Open curation board
                            </Link>
                        )}
                    </Box>

                    <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1.5, overflow: 'hidden' }}>
                        {filteredIncluded.slice(0, includedShown).map((s, idx) => (
                            <Box
                                key={s.id}
                                sx={{
                                    px: 2,
                                    py: 1.25,
                                    borderTop: idx > 0 ? '1px solid' : 'none',
                                    borderColor: 'divider',
                                    display: 'flex',
                                    alignItems: 'baseline',
                                    justifyContent: 'space-between',
                                    gap: 2,
                                    flexWrap: 'wrap',
                                }}
                            >
                                <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                                    <Typography sx={{ fontSize: TYPE.body, fontWeight: 500, color: 'text.primary' }}>
                                        {s.title}
                                        {s.year ? (
                                            <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400 }}>
                                                {' '}
                                                ({s.year})
                                            </Box>
                                        ) : null}
                                    </Typography>
                                    {(s.authors || s.journal) && (
                                        <Typography sx={{ fontSize: TYPE.meta, color: 'text.secondary', mt: 0.25 }}>
                                            {[s.authors, s.journal].filter(Boolean).join(' · ')}
                                        </Typography>
                                    )}
                                </Box>
                                {s.pmid && <PubMedLink pmid={s.pmid} />}
                            </Box>
                        ))}
                    </Box>

                    {filteredIncluded.length > includedShown && (
                        <Box sx={{ mt: 2, display: 'flex', justifyContent: 'center' }}>
                            <Button
                                variant="outlined"
                                size="small"
                                onClick={() => setIncludedShown((n) => n + STUDIES_PAGE)}
                                sx={{ textTransform: 'none', fontSize: TYPE.meta, fontWeight: 500 }}
                            >
                                Show more ({formatCount(filteredIncluded.length - includedShown)} remaining)
                            </Button>
                        </Box>
                    )}
                </SectionDisclosure>
            )}

            {/* 5. Collapsed Disclosure: Unified Screening & Selection Decisions */}
            {totalDecisions > 0 && (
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
                                        const firstStage = abstractRows.some((r) => r.needsLook)
                                            ? 'abstract'
                                            : 'fulltext';
                                        openDecisionsWithFilter(firstStage, 'needs_look');
                                    }}
                                    sx={{
                                        fontSize: TYPE.meta,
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
                                        fontSize: TYPE.meta,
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
                                        fontSize: TYPE.body,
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
            )}

            {/* 6. Collapsed Disclosure: Method & protocol (Synthesizer) OR Sources & imports (Manual) */}
            {(review || curationImports.length > 0) && (
                <SectionDisclosure
                    title={review ? 'Method & protocol' : 'Sources & imports'}
                    summaryMeta={
                        review
                            ? [sourceLabel, origin?.judges?.model, protocolText].filter(Boolean).join(' · ')
                            : `${formatCount(curationImports.length)} ${curationImports.length === 1 ? 'import' : 'imports'}`
                    }
                    expanded={methodOpen}
                    onChange={setMethodOpen}
                    testId="method-disclosure"
                >
                    {review ? (
                        <Stack spacing={2.5}>
                            <Box
                                sx={{
                                    display: 'grid',
                                    gridTemplateColumns: {
                                        xs: 'repeat(2, minmax(0, 1fr))',
                                        sm: 'repeat(auto-fit, minmax(150px, 1fr))',
                                    },
                                    gap: 1.5,
                                }}
                            >
                                {methodMetadata.map(({ label, value }) => (
                                    <Box key={label}>
                                        <Typography sx={{ fontSize: TYPE.meta, color: 'text.secondary', mb: 0.25 }}>
                                            {label}
                                        </Typography>
                                        <Typography
                                            sx={{
                                                fontSize: TYPE.meta,
                                                fontWeight: 600,
                                                color: 'text.primary',
                                                fontVariantNumeric: 'tabular-nums',
                                                wordBreak: 'break-word',
                                            }}
                                        >
                                            {value}
                                        </Typography>
                                    </Box>
                                ))}
                            </Box>

                            {review.search.query && (
                                <Box
                                    sx={{
                                        backgroundColor: '#f8fafc',
                                        border: '1px solid',
                                        borderColor: 'divider',
                                        borderRadius: 1.5,
                                        px: 1.75,
                                        py: 1.25,
                                    }}
                                >
                                    <Box
                                        sx={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            mb: 0.5,
                                        }}
                                    >
                                        <Typography
                                            sx={{ fontSize: TYPE.meta, fontWeight: 500, color: 'text.secondary' }}
                                        >
                                            Search query
                                        </Typography>
                                        <Tooltip title={copiedQuery ? 'Copied' : 'Copy query'}>
                                            <IconButton
                                                size="small"
                                                aria-label="Copy search query"
                                                onClick={handleCopyQuery}
                                                sx={{ p: 0.5, color: copiedQuery ? 'success.main' : 'text.secondary' }}
                                            >
                                                {copiedQuery ? (
                                                    <Check sx={{ fontSize: '0.95rem' }} />
                                                ) : (
                                                    <ContentCopy sx={{ fontSize: '0.95rem' }} />
                                                )}
                                            </IconButton>
                                        </Tooltip>
                                    </Box>
                                    <Box
                                        component="code"
                                        sx={{
                                            display: 'block',
                                            fontSize: TYPE.meta,
                                            lineHeight: 1.5,
                                            color: 'text.primary',
                                            wordBreak: 'break-word',
                                        }}
                                    >
                                        {review.search.query}
                                    </Box>
                                </Box>
                            )}

                            <Box>
                                <Typography
                                    sx={{ fontSize: TYPE.meta, fontWeight: 600, color: 'text.secondary', mb: 1 }}
                                >
                                    Abstract screening criteria
                                </Typography>
                                <CriteriaTable criteria={review.criteria.abstract} />
                            </Box>
                            <Box>
                                <Typography
                                    sx={{ fontSize: TYPE.meta, fontWeight: 600, color: 'text.secondary', mb: 1 }}
                                >
                                    Full-text screening criteria
                                </Typography>
                                <CriteriaTable criteria={review.criteria.fulltext} />
                            </Box>
                        </Stack>
                    ) : (
                        <Stack spacing={1.5}>
                            {curationImports.map((imp) => (
                                <Box
                                    key={imp.id}
                                    sx={{
                                        border: '1px solid',
                                        borderColor: 'divider',
                                        borderRadius: 1.5,
                                        px: 2,
                                        py: 1.25,
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'baseline',
                                        gap: 2,
                                        flexWrap: 'wrap',
                                    }}
                                >
                                    <Box>
                                        <Typography
                                            sx={{ fontSize: TYPE.body, fontWeight: 500, color: 'text.primary' }}
                                        >
                                            {imp.name}
                                        </Typography>
                                        {imp.neurostoreSearchParams && (
                                            <Box
                                                component="code"
                                                sx={{
                                                    display: 'block',
                                                    fontSize: TYPE.meta,
                                                    color: 'text.secondary',
                                                    mt: 0.25,
                                                }}
                                            >
                                                {imp.neurostoreSearchParams}
                                            </Box>
                                        )}
                                    </Box>
                                    <Typography
                                        sx={{
                                            fontSize: TYPE.meta,
                                            color: 'text.secondary',
                                            fontVariantNumeric: 'tabular-nums',
                                        }}
                                    >
                                        {formatCount(imp.numImported)} studies · {formatShortDate(imp.date)}
                                    </Typography>
                                </Box>
                            ))}
                        </Stack>
                    )}
                </SectionDisclosure>
            )}

            {/* Inline Override Dialogs */}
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
        </Stack>
    );
};

export default ProjectReview;
