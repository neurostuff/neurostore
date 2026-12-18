import { Search } from '@mui/icons-material';
import { Box, Button, InputAdornment, Link, TextField, Typography } from '@mui/material';
import { TYPE_SCALE } from 'global.styles';
import { ISynthesizerReview } from 'hooks/projects/Project.types';
import { ICurationStubStudy } from 'pages/Curation/Curation.types';
import { useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useProjectId } from 'stores/projects/ProjectStore';
import { formatCount, matches } from './ProjectReview.helpers';
import { PubMedLink, SectionDisclosure } from './ProjectReviewParts';

const STUDIES_PAGE = 10;

const IncludedStudiesSection = ({
    includedStubs,
    review,
}: {
    includedStubs: ICurationStubStudy[];
    review?: ISynthesizerReview;
}) => {
    const projectId = useProjectId();
    const [includedOpen, setIncludedOpen] = useState(false);
    const [includedQuery, setIncludedQuery] = useState('');
    const [includedShown, setIncludedShown] = useState(STUDIES_PAGE);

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

    if (includedStudyItems.length === 0) return null;

    return (
        <SectionDisclosure
            title={`Included studies (${formatCount(includedStudyItems.length)})`}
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
                        sx: { fontSize: TYPE_SCALE.meta },
                    }}
                    sx={{ flexGrow: 1, minWidth: 220 }}
                />
                {projectId && (
                    <Link
                        component={RouterLink}
                        to={`/projects/${projectId}/curation`}
                        sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 500, textDecoration: 'none' }}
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
                            <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 500, color: 'text.primary' }}>
                                {s.title}
                                {s.year ? (
                                    <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400 }}>
                                        {' '}
                                        ({s.year})
                                    </Box>
                                ) : null}
                            </Typography>
                            {(s.authors || s.journal) && (
                                <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', mt: 0.25 }}>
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
                        sx={{ textTransform: 'none', fontSize: TYPE_SCALE.meta, fontWeight: 500 }}
                    >
                        Show {formatCount(filteredIncluded.length - includedShown)} more
                    </Button>
                </Box>
            )}
        </SectionDisclosure>
    );
};

export default IncludedStudiesSection;
