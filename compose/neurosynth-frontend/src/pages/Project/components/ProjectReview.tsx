import { ExpandMore, OpenInNew } from '@mui/icons-material';
import {
    Accordion,
    AccordionDetails,
    AccordionSummary,
    Box,
    Button,
    Card,
    CardContent,
    Chip,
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
    Typography,
} from '@mui/material';
import {
    ISynthesizerDecision,
    ISynthesizerQuote,
    ISynthesizerReview,
    ISynthesizerSelection,
} from 'hooks/projects/Project.types';
import { useMemo, useState } from 'react';
import { useProjectOrigin, useProjectSynthesizerReview } from 'stores/projects/ProjectStore';

/**
 * The judges' decisions behind a project Synthesizer pushed: the protocol, where records were
 * lost, and each decision with its reason and the passages it quoted. Read-only: it is replaced
 * every time the review is pushed. The user's own audit of these decisions stays in the review
 * folder, on the review page Synthesizer serves locally.
 */

const PAGE = 50;

const FUNNEL: { key: string; label: string }[] = [
    { key: 'records', label: 'Records found' },
    { key: 'excluded_abstract', label: 'Excluded at the abstract' },
    { key: 'not_retrieved', label: 'No full text or record to read' },
    { key: 'excluded_fulltext', label: 'Excluded at full text' },
    { key: 'no_coordinates', label: 'Included, but no coordinates available' },
    { key: 'pending', label: 'Not judged yet' },
    { key: 'included', label: 'Included in the studyset' },
];

const decisionColor = (decision: string) =>
    decision === 'include' ? 'success' : decision === 'exclude' ? 'error' : 'warning';

const Quotes = ({ quotes }: { quotes: ISynthesizerQuote[] }) =>
    quotes.length ? (
        <Stack spacing={1} sx={{ marginTop: 1 }}>
            {quotes.map((q, i) => (
                <Box key={i} sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
                    {q.criterion && <Chip size="small" variant="outlined" label={q.criterion} />}
                    <Typography
                        variant="body2"
                        sx={{ borderLeft: '3px solid', borderColor: 'grey.300', paddingLeft: 1, color: 'muted.main' }}
                    >
                        {q.quote}
                    </Typography>
                </Box>
            ))}
        </Stack>
    ) : null;

const PubMedLink = ({ pmid }: { pmid: string }) => (
    <Link href={`https://pubmed.ncbi.nlm.nih.gov/${pmid}/`} target="_blank" rel="noreferrer" variant="body2">
        PMID {pmid} <OpenInNew sx={{ fontSize: '0.9rem', verticalAlign: 'middle' }} />
    </Link>
);

const CriteriaTable = ({
    criteria,
    exclusions,
}: {
    criteria: Record<string, string>;
    exclusions?: { criterion: string | null; excluded: number; only_reason: number }[];
}) => {
    const byCriterion = new Map((exclusions || []).map((row) => [row.criterion, row]));
    const unattributed = byCriterion.get(null);
    return (
        <Table size="small" sx={{ marginBottom: 2 }}>
            <TableHead>
                <TableRow>
                    <TableCell>Criterion</TableCell>
                    <TableCell />
                    {exclusions && <TableCell align="right">Excluded</TableCell>}
                    {exclusions && <TableCell align="right">As the only reason</TableCell>}
                </TableRow>
            </TableHead>
            <TableBody>
                {Object.entries(criteria).map(([id, text]) => (
                    <TableRow key={id}>
                        <TableCell sx={{ fontWeight: 'bold', whiteSpace: 'nowrap' }}>{id}</TableCell>
                        <TableCell>{text}</TableCell>
                        {exclusions && <TableCell align="right">{byCriterion.get(id)?.excluded || 0}</TableCell>}
                        {exclusions && <TableCell align="right">{byCriterion.get(id)?.only_reason || 0}</TableCell>}
                    </TableRow>
                ))}
                {unattributed && (
                    <TableRow>
                        <TableCell />
                        <TableCell sx={{ fontStyle: 'italic' }}>Excluded without a failed criterion</TableCell>
                        <TableCell align="right">{unattributed.excluded}</TableCell>
                        <TableCell align="right">0</TableCell>
                    </TableRow>
                )}
            </TableBody>
        </Table>
    );
};

const matches = (query: string, ...fields: (string | null | undefined)[]) =>
    !query || fields.some((f) => f?.toLowerCase().includes(query.toLowerCase()));

const ScreeningDecisions = ({ decisions }: { decisions: ISynthesizerDecision[] }) => {
    const [filter, setFilter] = useState<string>('all');
    const [query, setQuery] = useState('');
    const [shown, setShown] = useState(PAGE);
    const rows = decisions.filter(
        (d) => (filter === 'all' || d.decision === filter) && matches(query, d.title, d.pmid, d.reason)
    );
    return (
        <>
            <Box sx={{ display: 'flex', gap: 2, alignItems: 'center', marginBottom: 1 }}>
                <ToggleButtonGroup size="small" exclusive value={filter} onChange={(_, v) => v && setFilter(v)}>
                    <ToggleButton value="all">All ({decisions.length})</ToggleButton>
                    {['include', 'exclude', 'uncertain'].map((value) => {
                        const n = decisions.filter((d) => d.decision === value).length;
                        return n ? (
                            <ToggleButton key={value} value={value}>
                                {value === 'include' ? 'Included' : value === 'exclude' ? 'Excluded' : 'Uncertain'} ({n}
                                )
                            </ToggleButton>
                        ) : null;
                    })}
                </ToggleButtonGroup>
                <TextField
                    size="small"
                    placeholder="Search title, PMID or reason"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    sx={{ flexGrow: 1 }}
                />
            </Box>
            {rows.slice(0, shown).map((d) => (
                <Accordion key={d.pmid} disableGutters variant="outlined">
                    <AccordionSummary expandIcon={<ExpandMore />}>
                        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', width: '100%' }}>
                            <Chip
                                size="small"
                                color={decisionColor(d.decision)}
                                label={d.decision}
                                sx={{ minWidth: '72px' }}
                            />
                            <Typography variant="body2" sx={{ flexGrow: 1 }}>
                                {d.title || `PMID ${d.pmid}`} {d.year ? `(${d.year})` : ''}
                            </Typography>
                            {d.failed.map((c) => (
                                <Chip key={c} size="small" variant="outlined" color="error" label={c} />
                            ))}
                            {d.unclear.map((c) => (
                                <Chip key={c} size="small" variant="outlined" color="warning" label={`${c}?`} />
                            ))}
                        </Box>
                    </AccordionSummary>
                    <AccordionDetails>
                        <Typography variant="body2">{d.reason}</Typography>
                        <Quotes quotes={d.quotes} />
                        <Box sx={{ marginTop: 1 }}>
                            <PubMedLink pmid={d.pmid} />
                        </Box>
                    </AccordionDetails>
                </Accordion>
            ))}
            {rows.length > shown && (
                <Button onClick={() => setShown((n) => n + PAGE)} sx={{ marginTop: 1 }}>
                    Show more ({rows.length - shown} left)
                </Button>
            )}
            {!rows.length && <Typography sx={{ color: 'muted.main' }}>No decisions match.</Typography>}
        </>
    );
};

const SelectionDecisions = ({ review }: { review: ISynthesizerReview }) => {
    const [target, setTarget] = useState(review.targets[0]?.name || '');
    const [onlySelected, setOnlySelected] = useState(false);
    const byStudy = useMemo(() => {
        const groups = new Map<string, ISynthesizerSelection[]>();
        review.selections
            .filter((s) => s.target === target && (!onlySelected || s.selected))
            .forEach((s) => groups.set(s.pmid, [...(groups.get(s.pmid) || []), s]));
        return [...groups.entries()];
    }, [review.selections, target, onlySelected]);
    const description = review.targets.find((t) => t.name === target)?.description;

    return (
        <>
            <Box sx={{ display: 'flex', gap: 2, alignItems: 'center', marginBottom: 1 }}>
                <TextField
                    select
                    size="small"
                    label="Meta-analysis"
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                >
                    {review.targets.map((t) => (
                        <MenuItem key={t.name} value={t.name}>
                            {t.name}
                        </MenuItem>
                    ))}
                </TextField>
                <ToggleButtonGroup
                    size="small"
                    exclusive
                    value={onlySelected ? 'selected' : 'all'}
                    onChange={(_, v) => v && setOnlySelected(v === 'selected')}
                >
                    <ToggleButton value="all">All analyses</ToggleButton>
                    <ToggleButton value="selected">Selected only</ToggleButton>
                </ToggleButtonGroup>
            </Box>
            {description && (
                <Typography variant="body2" sx={{ color: 'muted.main', marginBottom: 1 }}>
                    {description}
                </Typography>
            )}
            <CriteriaTable
                criteria={{ ...review.criteria.selection_global, ...(review.criteria.selection_targets[target] || {}) }}
            />
            {byStudy.map(([pmid, analyses]) => (
                <Accordion key={pmid} disableGutters variant="outlined">
                    <AccordionSummary expandIcon={<ExpandMore />}>
                        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', width: '100%' }}>
                            <Chip
                                size="small"
                                color={analyses.some((a) => a.selected) ? 'success' : 'default'}
                                label={`${analyses.filter((a) => a.selected).length} of ${analyses.length}`}
                                sx={{ minWidth: '72px' }}
                            />
                            <Typography variant="body2">{review.studies[pmid] || `PMID ${pmid}`}</Typography>
                        </Box>
                    </AccordionSummary>
                    <AccordionDetails>
                        <Stack spacing={2}>
                            {analyses.map((a, i) => (
                                <Box key={i}>
                                    <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                                        <Chip
                                            size="small"
                                            color={a.selected ? 'success' : 'default'}
                                            label={a.selected ? 'selected' : 'left out'}
                                        />
                                        <Typography variant="body2" sx={{ fontWeight: 'bold' }}>
                                            {a.analysis}
                                        </Typography>
                                        {a.failed.map((c) => (
                                            <Chip key={c} size="small" variant="outlined" color="error" label={c} />
                                        ))}
                                    </Box>
                                    <Typography variant="body2" sx={{ marginTop: 0.5 }}>
                                        {a.reason}
                                    </Typography>
                                    <Quotes quotes={a.quotes} />
                                </Box>
                            ))}
                            <PubMedLink pmid={pmid} />
                        </Stack>
                    </AccordionDetails>
                </Accordion>
            ))}
            {!byStudy.length && <Typography sx={{ color: 'muted.main' }}>No analyses match.</Typography>}
        </>
    );
};

const ProjectReview = () => {
    const review = useProjectSynthesizerReview();
    const origin = useProjectOrigin();
    const [stage, setStage] = useState<'abstract' | 'fulltext' | 'selection'>('abstract');

    if (!review) {
        return <Typography sx={{ color: 'muted.main' }}>This project has no review from Synthesizer.</Typography>;
    }

    const pushed = origin?.pushed_at ? new Date(origin.pushed_at).toLocaleDateString() : null;

    return (
        <Stack spacing={3}>
            <Card variant="outlined">
                <CardContent>
                    <Typography variant="h6" gutterBottom>
                        How this review was made
                    </Typography>
                    {review.objective && (
                        <Typography variant="body1" gutterBottom>
                            {review.objective}
                        </Typography>
                    )}
                    <Typography variant="body2" sx={{ color: 'muted.main' }}>
                        An AI agent ran this review with Synthesizer on the owner's computer: it searched{' '}
                        {review.search.source === 'neurostore' ? 'NeuroStore' : 'PubMed'}, screened every record against
                        the criteria below, and chose which analyses go into each meta-analysis.
                        {origin?.judges?.model ? ` The decisions were made by ${origin.judges.model}.` : ''}
                        {origin?.protocol?.version ? ` Protocol version ${origin.protocol.version}` : ''}
                        {origin?.protocol?.amendments ? ` (${origin.protocol.amendments} amendments)` : ''}
                        {origin?.protocol?.version ? '.' : ''}
                        {pushed ? ` Pushed ${pushed}.` : ''}
                    </Typography>
                    {review.search.query && (
                        <Box
                            component="code"
                            sx={{
                                display: 'block',
                                marginTop: 1,
                                padding: 1,
                                backgroundColor: 'grey.100',
                                borderRadius: 1,
                                fontSize: '0.8rem',
                            }}
                        >
                            {review.search.query}
                        </Box>
                    )}
                </CardContent>
            </Card>

            <Card variant="outlined">
                <CardContent>
                    <Typography variant="h6" gutterBottom>
                        Where records were left out
                    </Typography>
                    <Table size="small">
                        <TableBody>
                            {FUNNEL.filter(({ key }) => key === 'records' || review.funnel[key]).map(
                                ({ key, label }) => (
                                    <TableRow key={key}>
                                        <TableCell sx={{ fontWeight: key === 'included' ? 'bold' : 'normal' }}>
                                            {label}
                                        </TableCell>
                                        <TableCell
                                            align="right"
                                            sx={{ fontWeight: key === 'included' ? 'bold' : 'normal' }}
                                        >
                                            {review.funnel[key] ?? 0}
                                        </TableCell>
                                    </TableRow>
                                )
                            )}
                        </TableBody>
                    </Table>
                </CardContent>
            </Card>

            <Box>
                <Tabs value={stage} onChange={(_, v) => setStage(v)} sx={{ marginBottom: 2 }}>
                    <Tab value="abstract" label="Abstract screening" />
                    <Tab value="fulltext" label="Full-text screening" />
                    <Tab value="selection" label="Analysis selection" />
                </Tabs>
                {stage === 'selection' ? (
                    <SelectionDecisions review={review} />
                ) : (
                    <Box key={stage}>
                        <CriteriaTable criteria={review.criteria[stage]} exclusions={review.stages[stage].exclusions} />
                        <ScreeningDecisions decisions={review.stages[stage].decisions} />
                    </Box>
                )}
            </Box>
        </Stack>
    );
};

export default ProjectReview;
