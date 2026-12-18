import { CheckCircleOutline, ExpandMore, OpenInNew } from '@mui/icons-material';
import {
    Accordion,
    AccordionDetails,
    AccordionSummary,
    Box,
    Link,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    Typography,
} from '@mui/material';
import { formatActor, formatShortDate } from 'components/ChangedInCompose/ChangedInCompose';
import { TYPE_SCALE } from 'global.styles';
import { IDecisionEdit } from 'hooks/decisionEdits/decisionEdits.helpers';
import { ISynthesizerQuote } from 'hooks/projects/Project.types';
import { formatCount, SURFACE_SX, TRANSITION_BG } from './ProjectReview.helpers';

export const StatusCell = ({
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
                fontSize: TYPE_SCALE.meta,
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

export const CriterionCode = ({ code, tone = 'error' }: { code: string; tone?: 'error' | 'warning' | 'neutral' }) => {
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
                fontSize: TYPE_SCALE.meta,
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

export const Quotes = ({ quotes }: { quotes: ISynthesizerQuote[] }) =>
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
                            fontSize: TYPE_SCALE.meta,
                            lineHeight: 1.55,
                            color: 'text.secondary',
                            maxWidth: '72ch',
                        }}
                    >
                        "{q.quote}"
                    </Typography>
                </Box>
            ))}
        </Stack>
    ) : null;

export const PubMedLink = ({ pmid }: { pmid: string }) => (
    <Link
        href={`https://pubmed.ncbi.nlm.nih.gov/${pmid}/`}
        target="_blank"
        rel="noreferrer"
        sx={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 0.4,
            fontSize: TYPE_SCALE.meta,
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

export const AgreedMark = ({ record, currentUserSub }: { record: IDecisionEdit; currentUserSub?: string }) => (
    <Box
        component="span"
        data-testid="agreed-mark"
        sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.4, color: '#2e7d32' }}
    >
        <CheckCircleOutline sx={{ fontSize: '0.85rem' }} />
        <Typography component="span" sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 500 }}>
            Agreed by {formatActor(record, currentUserSub)} · {formatShortDate(record.created_at)}
        </Typography>
    </Box>
);

export const SectionDisclosure = ({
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
                    fontSize: TYPE_SCALE.heading,
                    fontWeight: 600,
                    letterSpacing: '-0.015em',
                    color: 'text.primary',
                }}
            >
                {title}
            </Typography>
            {summaryMeta && (
                <Box sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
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

export const CriteriaTable = ({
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
                        <TableCell
                            sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 600, color: 'text.secondary', width: 88 }}
                        >
                            Criterion
                        </TableCell>
                        <TableCell sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 600, color: 'text.secondary' }}>
                            Definition
                        </TableCell>
                        {exclusions && (
                            <TableCell
                                align="right"
                                sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 600, color: 'text.secondary', width: 145 }}
                            >
                                Excluded
                            </TableCell>
                        )}
                        {exclusions && (
                            <TableCell
                                align="right"
                                sx={{
                                    fontSize: TYPE_SCALE.meta,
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
                                        fontSize: TYPE_SCALE.meta,
                                        fontWeight: 700,
                                        color: 'primary.dark',
                                        whiteSpace: 'nowrap',
                                        verticalAlign: 'top',
                                    }}
                                >
                                    {id}
                                </TableCell>
                                <TableCell sx={{ fontSize: TYPE_SCALE.meta, color: 'text.primary', lineHeight: 1.45 }}>
                                    {text}
                                </TableCell>
                                {exclusions && (
                                    <TableCell
                                        align="right"
                                        sx={{
                                            fontSize: TYPE_SCALE.meta,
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
                                            fontSize: TYPE_SCALE.meta,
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
                            <TableCell sx={{ fontSize: TYPE_SCALE.meta, fontStyle: 'italic', color: 'text.secondary' }}>
                                No specific criterion cited
                            </TableCell>
                            <TableCell
                                align="right"
                                sx={{ fontSize: TYPE_SCALE.meta, fontVariantNumeric: 'tabular-nums' }}
                            >
                                {formatCount(unattributed.excluded)}
                            </TableCell>
                            <TableCell
                                align="right"
                                sx={{
                                    fontSize: TYPE_SCALE.meta,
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
