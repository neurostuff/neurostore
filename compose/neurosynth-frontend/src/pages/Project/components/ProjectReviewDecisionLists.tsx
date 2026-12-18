import { EditOutlined, ExpandMore, Search } from '@mui/icons-material';
import {
    Accordion,
    AccordionDetails,
    AccordionSummary,
    Box,
    Button,
    InputAdornment,
    MenuItem,
    Stack,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from '@mui/material';
import ChangedInCompose from 'components/ChangedInCompose/ChangedInCompose';
import { TYPE_SCALE } from 'global.styles';
import { ISynthesizerReview } from 'hooks/projects/Project.types';
import { useMemo, useState } from 'react';
import { formatCount, matches, TRANSITION_BG } from './ProjectReview.helpers';
import { IUnifiedScreeningRow, IUnifiedSelectionRow } from './ProjectReview.model';
import { AgreedMark, CriteriaTable, CriterionCode, PubMedLink, Quotes, StatusCell } from './ProjectReviewParts';

const DECISIONS_PAGE = 15;

export const UnifiedScreeningList = ({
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
                            fontSize: TYPE_SCALE.meta,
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
                        sx: { fontSize: TYPE_SCALE.meta },
                    }}
                    sx={{ flexGrow: 1, minWidth: 220 }}
                />

                {filtered.length > 0 && (
                    <Typography
                        sx={{
                            fontSize: TYPE_SCALE.meta,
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
                                        <StatusCell status={row.currentStatus} reason={row.currentReason} />
                                        {row.originalLabel && (
                                            <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>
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
                                            <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>
                                                Decided by {row.decidedBy}
                                            </Typography>
                                        )}
                                    </Box>

                                    <Typography
                                        sx={{
                                            fontSize: TYPE_SCALE.body,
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
                                        <Typography
                                            sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', mt: 0.15 }}
                                        >
                                            {row.journal}
                                        </Typography>
                                    )}
                                </Box>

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
                                                        fontSize: TYPE_SCALE.meta,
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
                                                    fontSize: TYPE_SCALE.meta,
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
                            {row.override ? (
                                <Stack spacing={1.5}>
                                    <Box>
                                        <Typography
                                            sx={{
                                                fontSize: TYPE_SCALE.meta,
                                                fontWeight: 600,
                                                color: 'text.primary',
                                                mb: 0.5,
                                            }}
                                        >
                                            Current decision
                                        </Typography>
                                        <Typography
                                            sx={{ fontSize: TYPE_SCALE.body, color: 'text.primary', lineHeight: 1.5 }}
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
                                                    fontSize: TYPE_SCALE.meta,
                                                    fontWeight: 500,
                                                    color: 'primary.main',
                                                    userSelect: 'none',
                                                },
                                            }}
                                        >
                                            <summary>Synthesizer's rationale</summary>
                                            <Box sx={{ mt: 1 }}>
                                                {row.agentReason && (
                                                    <Typography
                                                        sx={{
                                                            fontSize: TYPE_SCALE.body,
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
                                                fontSize: TYPE_SCALE.body,
                                                color: 'text.primary',
                                                lineHeight: 1.55,
                                                maxWidth: '72ch',
                                            }}
                                        >
                                            {row.agentReason}
                                        </Typography>
                                    ) : row.currentReason ? (
                                        <Typography
                                            sx={{ fontSize: TYPE_SCALE.body, color: 'text.primary', lineHeight: 1.5 }}
                                        >
                                            Excluded: {row.currentReason}
                                        </Typography>
                                    ) : row.abstractText ? (
                                        <Typography
                                            sx={{
                                                fontSize: TYPE_SCALE.meta,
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
                        sx={{ textTransform: 'none', fontSize: TYPE_SCALE.meta, fontWeight: 500 }}
                    >
                        Show {formatCount(filtered.length - shown)} more
                    </Button>
                </Box>
            )}
            {!filtered.length && (
                <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary', py: 3, textAlign: 'center' }}>
                    No matching decisions.
                </Typography>
            )}
        </Box>
    );
};

export const SelectionDecisionsList = ({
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
                    InputProps={{ sx: { fontSize: TYPE_SCALE.meta } }}
                    InputLabelProps={{ sx: { fontSize: TYPE_SCALE.meta } }}
                >
                    {review.targets.map((t) => (
                        <MenuItem key={t.name} value={t.name} sx={{ fontSize: TYPE_SCALE.meta }}>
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
                            fontSize: TYPE_SCALE.meta,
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
                        fontSize: TYPE_SCALE.meta,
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
                        fontSize: TYPE_SCALE.body,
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
                                            fontSize: TYPE_SCALE.meta,
                                            fontWeight: 600,
                                            fontVariantNumeric: 'tabular-nums',
                                            minWidth: 72,
                                            flexShrink: 0,
                                        }}
                                    >
                                        {nUsed} of {analyses.length}
                                    </Box>
                                    <Typography
                                        sx={{ fontSize: TYPE_SCALE.body, fontWeight: 500, color: 'text.primary' }}
                                    >
                                        {review.studies[pmid] || `PMID ${pmid}`}
                                    </Typography>
                                    {nOverridden > 0 && (
                                        <Typography
                                            sx={{
                                                fontSize: TYPE_SCALE.meta,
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
                                                    <StatusCell status={a.currentUsed ? 'used' : 'not_used'} />
                                                    <Typography
                                                        sx={{
                                                            fontSize: TYPE_SCALE.body,
                                                            fontWeight: 600,
                                                            color: 'text.primary',
                                                        }}
                                                    >
                                                        {a.analysis}
                                                    </Typography>
                                                    {a.originalLabel && (
                                                        <Typography
                                                            sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}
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
                                                                    fontSize: TYPE_SCALE.meta,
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
                                                                fontSize: TYPE_SCALE.meta,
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
                                                        <Typography
                                                            sx={{ fontSize: TYPE_SCALE.body, color: 'text.primary' }}
                                                        >
                                                            {a.override.record.note}
                                                        </Typography>
                                                    )}
                                                    {(a.agentReason || a.agentQuotes.length > 0) && (
                                                        <Box
                                                            component="details"
                                                            sx={{
                                                                '& summary': {
                                                                    cursor: 'pointer',
                                                                    fontSize: TYPE_SCALE.meta,
                                                                    fontWeight: 500,
                                                                    color: 'primary.main',
                                                                    userSelect: 'none',
                                                                },
                                                            }}
                                                        >
                                                            <summary>Synthesizer's rationale</summary>
                                                            <Box sx={{ mt: 0.75 }}>
                                                                {a.agentReason && (
                                                                    <Typography
                                                                        sx={{
                                                                            fontSize: TYPE_SCALE.body,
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
                                                                fontSize: TYPE_SCALE.body,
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
                        sx={{ textTransform: 'none', fontSize: TYPE_SCALE.meta, fontWeight: 500 }}
                    >
                        Show {formatCount(byStudy.length - shown)} more
                    </Button>
                </Box>
            )}

            {!byStudy.length && (
                <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary', py: 3, textAlign: 'center' }}>
                    No matching analyses.
                </Typography>
            )}
        </Box>
    );
};
