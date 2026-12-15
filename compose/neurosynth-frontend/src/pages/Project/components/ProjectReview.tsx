import { useAuth0 } from '@auth0/auth0-react';
import { Check, ContentCopy, ExpandMore, OpenInNew, Search } from '@mui/icons-material';
import {
    Accordion,
    AccordionDetails,
    AccordionSummary,
    Box,
    Button,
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
import {
    ISynthesizerDecision,
    ISynthesizerQuote,
    ISynthesizerReview,
    ISynthesizerSelection,
} from 'hooks/projects/Project.types';
import ChangedInCompose from 'components/ChangedInCompose/ChangedInCompose';
import { useGetAnnotationById } from 'hooks';
import {
    exclusionLabels,
    IAnnotationNote,
    IStudyPlacement,
    placements,
} from 'hooks/decisionEdits/decisionEdits.helpers';
import { useDecisionEditRecords } from 'hooks/decisionEdits/decisionEdits.records';
import { useMemo, useState } from 'react';
import {
    useProjectCurationColumns,
    useProjectCurationExclusionTags,
    useProjectCurationPrismaConfig,
    useProjectExtractionAnnotationId,
    useProjectId,
    useProjectOrigin,
    useProjectSynthesizerReview,
    useProjectUser,
} from 'stores/projects/ProjectStore';
import { IReviewChange, screeningChanges, selectionChanges, selectionKey } from './ProjectReview.changes';

/**
 * The judges' decisions behind a project Synthesizer pushed: the protocol, study selection funnel,
 * and each decision with its rationale and supporting quotes. Read-only here; the next push
 * replaces it. A decision the project's curation or annotation now holds differently is marked,
 * with who changed it and when if the viewer can read the decision-edit records (neurostore ADR 0026).
 */

const PAGE = 50;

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

const FUNNEL: { key: string; label: string; tone: 'primary' | 'success' | 'muted' }[] = [
    { key: 'records', label: 'Records identified', tone: 'primary' },
    { key: 'excluded_abstract', label: 'Excluded at abstract screening', tone: 'muted' },
    { key: 'not_retrieved', label: 'No full text or record available', tone: 'muted' },
    { key: 'excluded_fulltext', label: 'Excluded at full-text screening', tone: 'muted' },
    { key: 'no_coordinates', label: 'Included, no coordinates available', tone: 'muted' },
    { key: 'pending', label: 'Pending review', tone: 'muted' },
    { key: 'included', label: 'Included in studyset', tone: 'success' },
];

const formatCount = (n: number) => n.toLocaleString();

const formatPercent = (part: number, total: number) => {
    if (!total) return '';
    const pct = (part / total) * 100;
    if (pct > 0 && pct < 1) return '<1%';
    return `${Math.round(pct)}%`;
};

const StatusCell = ({ status }: { status: 'include' | 'exclude' | 'uncertain' | 'selected' | 'not_selected' | string }) => {
    const config =
        status === 'include' || status === 'selected'
            ? {
                  label: status === 'selected' ? 'Selected' : 'Included',
                  bg: 'rgba(76, 175, 80, 0.12)',
                  color: '#2e7d32',
                  dot: '#4caf50',
              }
            : status === 'exclude'
              ? {
                    label: 'Excluded',
                    bg: 'rgba(255, 107, 107, 0.12)',
                    color: '#c62828',
                    dot: '#ff6b6b',
                }
              : status === 'uncertain'
                ? {
                      label: 'Uncertain',
                      bg: 'rgba(223, 194, 58, 0.18)',
                      color: '#8a6d0b',
                      dot: '#bfa73f',
                  }
                : {
                      label: status === 'not_selected' ? 'Not selected' : status,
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
                minWidth: 88,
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
            {config.label}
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

    const maxExcluded = Math.max(
        1,
        totalDecisions || 0,
        ...(exclusions || []).map((row) => row.excluded)
    );

    return (
        <Box
            sx={{
                border: '1px solid',
                borderColor: 'divider',
                borderRadius: 1.5,
                overflow: 'hidden',
                mb: 2.5,
            }}
        >
            <Table size="small">
                <TableHead>
                    <TableRow sx={{ backgroundColor: '#f8fafc' }}>
                        <TableCell sx={{ fontSize: TYPE.meta, fontWeight: 600, color: 'text.secondary', width: 92 }}>
                            Criterion
                        </TableCell>
                        <TableCell sx={{ fontSize: TYPE.meta, fontWeight: 600, color: 'text.secondary' }}>
                            Definition
                        </TableCell>
                        {exclusions && (
                            <TableCell
                                align="right"
                                sx={{ fontSize: TYPE.meta, fontWeight: 600, color: 'text.secondary', width: 150 }}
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
                                    width: 110,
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
                            <TableRow
                                key={id}
                                sx={{
                                    '&:last-child td': isLast ? { borderBottom: 0 } : {},
                                }}
                            >
                                <TableCell sx={{ fontSize: TYPE.meta, fontWeight: 700, color: 'primary.dark', whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                                    {id}
                                </TableCell>
                                <TableCell sx={{ fontSize: TYPE.meta, color: 'text.primary', lineHeight: 1.45 }}>
                                    {text}
                                </TableCell>
                                {exclusions && (
                                    <TableCell align="right" sx={{ fontSize: TYPE.meta, fontVariantNumeric: 'tabular-nums', verticalAlign: 'top' }}>
                                        <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 1, justifyContent: 'flex-end', width: '100%' }}>
                                            <Box
                                                sx={{
                                                    display: { xs: 'none', sm: 'block' },
                                                    width: 64,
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
                                            <Box component="span" sx={{ fontWeight: excluded > 0 ? 600 : 400, color: excluded > 0 ? 'text.primary' : 'text.secondary', minWidth: 28, textAlign: 'right' }}>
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
                            <TableCell align="right" sx={{ fontSize: TYPE.meta, fontVariantNumeric: 'tabular-nums', color: 'text.secondary' }}>
                                0
                            </TableCell>
                        </TableRow>
                    )}
                </TableBody>
            </Table>
        </Box>
    );
};

const matches = (query: string, ...fields: (string | null | undefined)[]) =>
    !query || fields.some((f) => f?.toLowerCase().includes(query.toLowerCase()));

interface IReviewChanges {
    abstract: Map<string, IReviewChange>;
    fulltext: Map<string, IReviewChange>;
    selection: Map<string, IReviewChange>;
    /** Whether the viewer can read who made each change (only the owner can). */
    recordsReadable: boolean;
}

const NO_CHANGES = new Map<string, IReviewChange>();

/** The agent's decisions the project now holds differently: on the curation board, in the annotation. */
const useReviewChanges = (review: ISynthesizerReview | undefined): IReviewChanges => {
    const { user } = useAuth0();
    const projectUser = useProjectUser();
    const owner = !!user?.sub && user.sub === projectUser;
    const { byKey } = useDecisionEditRecords(useProjectId(), owner && !!review);
    const columns = useProjectCurationColumns();
    const prisma = useProjectCurationPrismaConfig();
    const exclusionTags = useProjectCurationExclusionTags();
    const { data: annotation } = useGetAnnotationById(useProjectExtractionAnnotationId());
    const notes = (annotation as { notes?: IAnnotationNote[] } | undefined)?.notes;

    return useMemo(() => {
        if (!review) return { abstract: NO_CHANGES, fulltext: NO_CHANGES, selection: NO_CHANGES, recordsReadable: owner };
        const byPmid = new Map<string, IStudyPlacement>();
        placements(columns, exclusionLabels(prisma, exclusionTags)).forEach(({ pmid, placement }) => {
            if (pmid) byPmid.set(pmid, placement);
        });
        return {
            abstract: screeningChanges(review.stages.abstract.decisions, 'abstract', byPmid, byKey),
            fulltext: screeningChanges(review.stages.fulltext.decisions, 'fulltext', byPmid, byKey),
            selection: selectionChanges(review.selections, notes, review.studies, byKey),
            recordsReadable: owner,
        };
    }, [review, columns, prisma, exclusionTags, notes, byKey, owner]);
};

const ScreeningDecisions = ({
    decisions,
    changes = NO_CHANGES,
    recordsReadable = false,
}: {
    decisions: ISynthesizerDecision[];
    changes?: Map<string, IReviewChange>;
    recordsReadable?: boolean;
}) => {
    const [filter, setFilter] = useState<string>('all');
    const [query, setQuery] = useState('');
    const [shown, setShown] = useState(PAGE);
    const rows = decisions.filter(
        (d) =>
            (filter === 'all' || (filter === 'changed' ? changes.has(d.pmid) : d.decision === filter)) &&
            matches(query, d.title, d.pmid, d.reason)
    );

    return (
        <Box>
            <Box
                sx={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 1.5,
                    alignItems: 'center',
                    mb: 2,
                }}
            >
                <ToggleButtonGroup
                    size="small"
                    exclusive
                    value={filter}
                    onChange={(_, v) => {
                        if (v) {
                            setFilter(v);
                            setShown(PAGE);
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
                    <ToggleButton value="all">All ({formatCount(decisions.length)})</ToggleButton>
                    {['include', 'exclude', 'uncertain'].map((value) => {
                        const n = decisions.filter((d) => d.decision === value).length;
                        return n ? (
                            <ToggleButton key={value} value={value}>
                                {value === 'include' ? 'Included' : value === 'exclude' ? 'Excluded' : 'Uncertain'} (
                                {formatCount(n)})
                            </ToggleButton>
                        ) : null;
                    })}
                    {changes.size > 0 && (
                        <ToggleButton value="changed">Changed in Compose ({formatCount(changes.size)})</ToggleButton>
                    )}
                </ToggleButtonGroup>

                <TextField
                    size="small"
                    placeholder="Search title, PMID, or rationale"
                    value={query}
                    onChange={(e) => {
                        setQuery(e.target.value);
                        setShown(PAGE);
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

                {rows.length > 0 && (
                    <Typography
                        sx={{
                            fontSize: TYPE.meta,
                            color: 'text.secondary',
                            fontVariantNumeric: 'tabular-nums',
                            whiteSpace: 'nowrap',
                        }}
                    >
                        Showing {formatCount(Math.min(shown, rows.length))} of {formatCount(rows.length)}
                    </Typography>
                )}
            </Box>

            <Box
                sx={{
                    border: rows.length ? '1px solid' : 'none',
                    borderColor: 'divider',
                    borderRadius: 1.5,
                    overflow: 'hidden',
                }}
            >
                {rows.slice(0, shown).map((d, idx) => (
                    <Accordion
                        key={d.pmid}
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
                                    flexWrap: { xs: 'wrap', sm: 'nowrap' },
                                }}
                            >
                                <StatusCell status={d.decision} />
                                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                                    <Typography
                                        sx={{
                                            fontSize: TYPE.body,
                                            fontWeight: 500,
                                            color: 'text.primary',
                                            lineHeight: 1.4,
                                        }}
                                    >
                                        {d.title || `PMID ${d.pmid}`}
                                        {d.year ? (
                                            <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400 }}>
                                                {' '}
                                                ({d.year})
                                            </Box>
                                        ) : null}
                                    </Typography>
                                    {d.journal && (
                                        <Typography sx={{ fontSize: TYPE.meta, color: 'text.secondary', mt: 0.15 }}>
                                            {d.journal}
                                        </Typography>
                                    )}
                                    {changes.has(d.pmid) && (
                                        <ReviewChange change={changes.get(d.pmid)!} recordsReadable={recordsReadable} />
                                    )}
                                </Box>
                                {(d.failed.length > 0 || d.unclear.length > 0) && (
                                    <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', flexShrink: 0 }}>
                                        {d.failed.map((c) => (
                                            <CriterionCode key={c} code={c} tone="error" />
                                        ))}
                                        {d.unclear.map((c) => (
                                            <CriterionCode key={c} code={`${c}?`} tone="warning" />
                                        ))}
                                    </Box>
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
                            {d.reason && (
                                <Typography
                                    sx={{
                                        fontSize: TYPE.body,
                                        color: 'text.primary',
                                        lineHeight: 1.55,
                                        maxWidth: '72ch',
                                    }}
                                >
                                    {d.reason}
                                </Typography>
                            )}
                            <Quotes quotes={d.quotes} />
                            <Box sx={{ mt: 1.5 }}>
                                <PubMedLink pmid={d.pmid} />
                            </Box>
                        </AccordionDetails>
                    </Accordion>
                ))}
            </Box>

            {rows.length > shown && (
                <Box sx={{ mt: 2, display: 'flex', justifyContent: 'center' }}>
                    <Button
                        variant="outlined"
                        size="small"
                        onClick={() => setShown((n) => n + PAGE)}
                        sx={{ textTransform: 'none', fontSize: TYPE.meta, fontWeight: 500 }}
                    >
                        Show more ({formatCount(rows.length - shown)} remaining)
                    </Button>
                </Box>
            )}
            {!rows.length && (
                <Typography sx={{ fontSize: TYPE.body, color: 'text.secondary', py: 3, textAlign: 'center' }}>
                    No matching decisions.
                </Typography>
            )}
        </Box>
    );
};

const ReviewChange = ({ change, recordsReadable }: { change: IReviewChange; recordsReadable: boolean }) => (
    <Box sx={{ mt: 0.5 }}>
        <ChangedInCompose
            kind={change.kind}
            from={change.from}
            to={change.to}
            record={change.record}
            recordsReadable={recordsReadable}
        />
    </Box>
);

const SelectionDecisions = ({
    review,
    changes = NO_CHANGES,
    recordsReadable = false,
}: {
    review: ISynthesizerReview;
    changes?: Map<string, IReviewChange>;
    recordsReadable?: boolean;
}) => {
    const [target, setTarget] = useState(review.targets[0]?.name || '');
    const [show, setShow] = useState<'all' | 'selected' | 'changed'>('all');

    const targetSelections = useMemo(
        () => review.selections.filter((s) => s.target === target),
        [review.selections, target]
    );

    const selectedCount = useMemo(
        () => targetSelections.filter((s) => s.selected).length,
        [targetSelections]
    );

    const changedCount = useMemo(
        () => targetSelections.filter((s) => changes.has(selectionKey(s))).length,
        [targetSelections, changes]
    );

    const byStudy = useMemo(() => {
        const groups = new Map<string, ISynthesizerSelection[]>();
        targetSelections
            .filter((s) => show === 'all' || (show === 'selected' ? s.selected : changes.has(selectionKey(s))))
            .forEach((s) => groups.set(s.pmid, [...(groups.get(s.pmid) || []), s]));
        return [...groups.entries()];
    }, [targetSelections, show, changes]);

    const description = review.targets.find((t) => t.name === target)?.description;

    return (
        <Box>
            <Box
                sx={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 1.5,
                    alignItems: 'center',
                    mb: 2,
                }}
            >
                <TextField
                    select
                    size="small"
                    label="Meta-analysis"
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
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
                    value={show === 'changed' && !changedCount ? 'all' : show}
                    onChange={(_, v) => v && setShow(v)}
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
                    <ToggleButton value="all">All analyses ({formatCount(targetSelections.length)})</ToggleButton>
                    <ToggleButton value="selected">Selected only ({formatCount(selectedCount)})</ToggleButton>
                    {changedCount > 0 && (
                        <ToggleButton value="changed">Changed in Compose ({formatCount(changedCount)})</ToggleButton>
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
                    sx={{
                        fontSize: TYPE.body,
                        color: 'text.secondary',
                        lineHeight: 1.5,
                        maxWidth: '70ch',
                        mb: 2,
                    }}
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
                {byStudy.map(([pmid, analyses], idx) => {
                    const nSelected = analyses.filter((a) => a.selected).length;
                    const nChanged = analyses.filter((a) => changes.has(selectionKey(a))).length;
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
                                            backgroundColor: nSelected > 0 ? 'rgba(76, 175, 80, 0.12)' : '#f1f5f9',
                                            color: nSelected > 0 ? '#2e7d32' : '#475569',
                                            fontSize: TYPE.meta,
                                            fontWeight: 600,
                                            fontVariantNumeric: 'tabular-nums',
                                            minWidth: 72,
                                            flexShrink: 0,
                                        }}
                                    >
                                        {nSelected} of {analyses.length}
                                    </Box>
                                    <Typography sx={{ fontSize: TYPE.body, fontWeight: 500, color: 'text.primary' }}>
                                        {review.studies[pmid] || `PMID ${pmid}`}
                                    </Typography>
                                    {nChanged > 0 && (
                                        <Typography
                                            sx={{ fontSize: TYPE.meta, color: 'warning.dark', ml: 'auto', flexShrink: 0 }}
                                        >
                                            {nChanged} changed in Compose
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
                                <Stack spacing={2} divider={<Box sx={{ borderBottom: '1px solid', borderColor: 'divider' }} />}>
                                    {analyses.map((a, i) => (
                                        <Box key={i}>
                                            <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                                                <StatusCell status={a.selected ? 'selected' : 'not_selected'} />
                                                <Typography sx={{ fontSize: TYPE.body, fontWeight: 600, color: 'text.primary' }}>
                                                    {a.analysis}
                                                </Typography>
                                                {a.failed.map((c) => (
                                                    <CriterionCode key={c} code={c} tone="error" />
                                                ))}
                                            </Box>
                                            {changes.has(selectionKey(a)) && (
                                                <ReviewChange
                                                    change={changes.get(selectionKey(a))!}
                                                    recordsReadable={recordsReadable}
                                                />
                                            )}
                                            {a.reason && (
                                                <Typography
                                                    sx={{
                                                        fontSize: TYPE.body,
                                                        color: 'text.primary',
                                                        lineHeight: 1.5,
                                                        maxWidth: '72ch',
                                                        mt: 1,
                                                    }}
                                                >
                                                    {a.reason}
                                                </Typography>
                                            )}
                                            <Quotes quotes={a.quotes} />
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

            {!byStudy.length && (
                <Typography sx={{ fontSize: TYPE.body, color: 'text.secondary', py: 3, textAlign: 'center' }}>
                    No matching analyses.
                </Typography>
            )}
        </Box>
    );
};

const ProjectReview = () => {
    const review = useProjectSynthesizerReview();
    const origin = useProjectOrigin();
    const changes = useReviewChanges(review);
    const [stage, setStage] = useState<'abstract' | 'fulltext' | 'selection'>('abstract');
    const [copiedQuery, setCopiedQuery] = useState(false);

    if (!review) {
        return (
            <Typography sx={{ fontSize: TYPE.body, color: 'text.secondary', py: 2 }}>
                This project does not have a Synthesizer review.
            </Typography>
        );
    }

    const sourceLabel = review.search.source === 'neurostore' ? 'NeuroStore' : 'PubMed';
    const pushed = origin?.pushed_at ? new Date(origin.pushed_at).toLocaleDateString() : null;
    const amendments = origin?.protocol?.amendments;
    const protocolText = origin?.protocol?.version
        ? `Protocol v${origin.protocol.version}${
              amendments ? ` (${amendments} ${amendments === 1 ? 'amendment' : 'amendments'})` : ''
          }`
        : null;
    const dateRange =
        review.search.date_from || review.search.date_to
            ? `${review.search.date_from || 'Start'} to ${review.search.date_to || 'present'}`
            : null;

    const totalRecords = review.funnel.records ?? 0;
    const includedRecords = review.funnel.included ?? 0;
    const visibleFunnel = FUNNEL.filter(({ key }) => key === 'records' || review.funnel[key]);

    const metadataItems: { label: string; value: string }[] = [
        { label: 'Study source', value: sourceLabel },
        ...(origin?.judges?.model ? [{ label: 'Judge model', value: origin.judges.model }] : []),
        ...(protocolText ? [{ label: 'Protocol', value: protocolText }] : []),
        ...(dateRange ? [{ label: 'Date window', value: dateRange }] : []),
        ...(pushed ? [{ label: 'Uploaded', value: pushed }] : []),
    ];

    const handleCopyQuery = () => {
        if (!review.search.query) return;
        navigator.clipboard?.writeText(review.search.query).catch(() => {});
        setCopiedQuery(true);
        window.setTimeout(() => setCopiedQuery(false), 1800);
    };

    const changedTotal = changes.abstract.size + changes.fulltext.size + changes.selection.size;
    const abstractCount = review.stages.abstract.decisions.length;
    const fulltextCount = review.stages.fulltext.decisions.length;
    const targetCount = review.targets.length;

    return (
        <Stack spacing={3}>
            {/* Top editorial overview band: Review summary + Study selection funnel */}
            <Box
                sx={{
                    display: 'grid',
                    gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1.2fr) minmax(0, 1fr)' },
                    gap: 2.5,
                    alignItems: 'stretch',
                }}
            >
                {/* Review summary */}
                <Box
                    sx={{
                        ...SURFACE_SX,
                        borderTop: '3px solid',
                        borderTopColor: 'primary.main',
                        p: { xs: 2.5, md: 3 },
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 2,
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
                                mb: 1,
                            }}
                        >
                            Review summary
                        </Typography>
                        {review.objective && (
                            <Typography
                                sx={{
                                    fontSize: TYPE.body,
                                    color: 'text.primary',
                                    lineHeight: 1.55,
                                    maxWidth: '65ch',
                                    mb: 1,
                                }}
                            >
                                {review.objective}
                            </Typography>
                        )}
                        <Typography
                            sx={{
                                fontSize: TYPE.meta,
                                color: 'text.secondary',
                                lineHeight: 1.5,
                                maxWidth: '65ch',
                            }}
                        >
                            Run locally with Synthesizer by searching {sourceLabel}, screening each record against the
                            criteria below, and selecting eligible analyses for each meta-analysis.
                        </Typography>
                    </Box>

                    {/* Structured provenance metadata grid */}
                    <Box
                        sx={{
                            display: 'grid',
                            gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(auto-fit, minmax(140px, 1fr))' },
                            gap: 1.5,
                            pt: 2,
                            borderTop: '1px solid',
                            borderColor: 'divider',
                        }}
                    >
                        {metadataItems.map(({ label, value }) => (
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

                    {/* Search query */}
                    {review.search.query && (
                        <Box
                            sx={{
                                mt: 'auto',
                                backgroundColor: '#f8fafc',
                                border: '1px solid',
                                borderColor: 'divider',
                                borderRadius: 1.5,
                                px: 1.75,
                                py: 1.25,
                            }}
                        >
                            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
                                <Typography sx={{ fontSize: TYPE.meta, fontWeight: 500, color: 'text.secondary' }}>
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
                </Box>

                {/* Study selection funnel */}
                <Box
                    sx={{
                        ...SURFACE_SX,
                        p: { xs: 2.5, md: 3 },
                        display: 'flex',
                        flexDirection: 'column',
                    }}
                >
                    <Box
                        sx={{
                            display: 'flex',
                            alignItems: 'baseline',
                            justifyContent: 'space-between',
                            gap: 1,
                            mb: 1.5,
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
                            Study selection
                        </Typography>
                        {totalRecords > 0 && (
                            <Typography
                                sx={{
                                    fontSize: TYPE.meta,
                                    color: 'text.secondary',
                                    fontVariantNumeric: 'tabular-nums',
                                }}
                            >
                                {formatCount(includedRecords)} of {formatCount(totalRecords)} included (
                                {formatPercent(includedRecords, totalRecords)})
                            </Typography>
                        )}
                    </Box>

                    <Table size="small" sx={{ '& td': { px: 0, py: 1.1 } }}>
                        <TableBody>
                            {visibleFunnel.map(({ key, label, tone }, idx) => {
                                const count = review.funnel[key] ?? 0;
                                const pct = totalRecords > 0 ? Math.min(100, (count / totalRecords) * 100) : 0;
                                const isIncluded = key === 'included';
                                const isLast = idx === visibleFunnel.length - 1;
                                const barColor =
                                    tone === 'primary'
                                        ? 'primary.main'
                                        : tone === 'success'
                                          ? 'success.main'
                                          : '#94a3b8';

                                return (
                                    <TableRow
                                        key={key}
                                        sx={{
                                            '& td': isLast ? { borderBottom: 0 } : { borderColor: '#eef2f6' },
                                        }}
                                    >
                                        <TableCell sx={{ width: '100%', pr: 2 }}>
                                            <Typography
                                                sx={{
                                                    fontSize: TYPE.meta,
                                                    fontWeight: isIncluded || key === 'records' ? 600 : 400,
                                                    color: isIncluded ? '#2e7d32' : 'text.primary',
                                                    mb: 0.6,
                                                }}
                                            >
                                                {label}
                                            </Typography>
                                            <Box
                                                sx={{
                                                    width: '100%',
                                                    height: 6,
                                                    borderRadius: 99,
                                                    backgroundColor: '#eef2f6',
                                                    overflow: 'hidden',
                                                }}
                                            >
                                                {count > 0 && (
                                                    <Box
                                                        sx={{
                                                            width: `${Math.max(2, pct)}%`,
                                                            height: '100%',
                                                            backgroundColor: barColor,
                                                            borderRadius: 99,
                                                        }}
                                                    />
                                                )}
                                            </Box>
                                        </TableCell>
                                        <TableCell
                                            align="right"
                                            sx={{
                                                verticalAlign: 'top',
                                                whiteSpace: 'nowrap',
                                                fontVariantNumeric: 'tabular-nums',
                                            }}
                                        >
                                            <Typography
                                                component="span"
                                                sx={{
                                                    fontSize: TYPE.meta,
                                                    fontWeight: 600,
                                                    color: isIncluded ? '#2e7d32' : 'text.primary',
                                                }}
                                            >
                                                {formatCount(count)}
                                            </Typography>
                                            {totalRecords > 0 && (
                                                <Typography
                                                    component="span"
                                                    sx={{
                                                        display: 'block',
                                                        fontSize: TYPE.meta,
                                                        color: 'text.secondary',
                                                    }}
                                                >
                                                    {formatPercent(count, totalRecords)}
                                                </Typography>
                                            )}
                                        </TableCell>
                                    </TableRow>
                                );
                            })}
                        </TableBody>
                    </Table>
                </Box>
            </Box>

            {/* Stage decision explorer */}
            <Box sx={{ ...SURFACE_SX, overflow: 'hidden' }}>
                <Box
                    sx={{
                        backgroundColor: '#f8fafc',
                        borderBottom: '1px solid',
                        borderColor: 'divider',
                        px: { xs: 1.5, md: 3 },
                        pt: 1,
                    }}
                >
                    <Tabs
                        value={stage}
                        onChange={(_, v) => setStage(v)}
                        variant="scrollable"
                        scrollButtons="auto"
                        sx={{
                            minHeight: 44,
                            '& .MuiTab-root': {
                                textTransform: 'none',
                                fontSize: TYPE.body,
                                fontWeight: 500,
                                minHeight: 44,
                                px: 2,
                                color: 'text.secondary',
                                fontVariantNumeric: 'tabular-nums',
                            },
                            '& .Mui-selected': {
                                color: 'primary.main',
                                fontWeight: 600,
                            },
                            '& .MuiTabs-indicator': {
                                height: 3,
                                borderRadius: '3px 3px 0 0',
                                backgroundColor: 'primary.main',
                            },
                        }}
                    >
                        <Tab
                            value="abstract"
                            label={
                                abstractCount
                                    ? `Abstract screening (${formatCount(abstractCount)})`
                                    : 'Abstract screening'
                            }
                        />
                        <Tab
                            value="fulltext"
                            label={
                                fulltextCount
                                    ? `Full-text screening (${formatCount(fulltextCount)})`
                                    : 'Full-text screening'
                            }
                        />
                        <Tab
                            value="selection"
                            label={
                                targetCount
                                    ? `Analysis selection (${formatCount(targetCount)})`
                                    : 'Analysis selection'
                            }
                        />
                    </Tabs>
                </Box>

                <Box sx={{ p: { xs: 2, md: 3 } }}>
                    {changedTotal > 0 && (
                        <Typography
                            data-testid="review-changed-summary"
                            sx={{ fontSize: TYPE.meta, color: 'text.secondary', lineHeight: 1.5, maxWidth: '72ch', mb: 2 }}
                        >
                            These are the agent's decisions. {formatCount(changedTotal)}{' '}
                            {changedTotal === 1 ? 'has' : 'have'} since been changed in Compose (
                            {[
                                [changes.abstract.size, 'abstract'],
                                [changes.fulltext.size, 'full text'],
                                [changes.selection.size, 'analysis selection'],
                            ]
                                .filter(([n]) => n)
                                .map(([n, label]) => `${formatCount(n as number)} ${label}`)
                                .join(', ')}
                            ) and {changedTotal === 1 ? 'is' : 'are'} marked below. The project's curation and
                            extraction hold the changes.
                        </Typography>
                    )}
                    {stage === 'selection' ? (
                        <SelectionDecisions
                            review={review}
                            changes={changes.selection}
                            recordsReadable={changes.recordsReadable}
                        />
                    ) : (
                        <Box key={stage}>
                            <CriteriaTable
                                criteria={review.criteria[stage]}
                                exclusions={review.stages[stage].exclusions}
                                totalDecisions={review.stages[stage].decisions.length}
                            />
                            <ScreeningDecisions
                                decisions={review.stages[stage].decisions}
                                changes={changes[stage]}
                                recordsReadable={changes.recordsReadable}
                            />
                        </Box>
                    )}
                </Box>
            </Box>
        </Stack>
    );
};

export default ProjectReview;
