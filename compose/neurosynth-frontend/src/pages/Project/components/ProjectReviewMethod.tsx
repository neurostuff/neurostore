import { Check, ContentCopy } from '@mui/icons-material';
import { Box, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import { formatShortDate } from 'components/ChangedInCompose/ChangedInCompose';
import { TYPE_SCALE } from 'global.styles';
import { ISynthesizerReview } from 'hooks/projects/Project.types';
import { useState } from 'react';
import { useProjectCurationImports, useProjectOrigin } from 'stores/projects/ProjectStore';
import { formatCount } from './ProjectReview.helpers';
import { CriteriaTable, SectionDisclosure } from './ProjectReviewParts';

const MethodSection = ({ review }: { review?: ISynthesizerReview }) => {
    const origin = useProjectOrigin();
    const curationImports = useProjectCurationImports();
    const [methodOpen, setMethodOpen] = useState(false);
    const [copiedQuery, setCopiedQuery] = useState(false);

    const handleCopyQuery = () => {
        if (!review?.search.query) return;
        navigator.clipboard?.writeText(review.search.query).catch(() => {});
        setCopiedQuery(true);
        window.setTimeout(() => setCopiedQuery(false), 1800);
    };

    const sourceLabel = review ? (review.search.source === 'neurostore' ? 'NeuroStore' : 'PubMed') : null;
    const pushed = origin?.pushed_at ? new Date(origin.pushed_at).toLocaleDateString() : null;
    const amendments = origin?.protocol?.amendments;
    const protocolText = origin?.protocol?.version
        ? `Protocol v${origin.protocol.version}${
              amendments ? `, ${amendments} ${amendments === 1 ? 'amendment' : 'amendments'}` : ''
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
              ...(pushed ? [{ label: 'Pushed', value: pushed }] : []),
          ]
        : [];

    if (!review && curationImports.length === 0) return null;

    return (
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
                                <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', mb: 0.25 }}>
                                    {label}
                                </Typography>
                                <Typography
                                    sx={{
                                        fontSize: TYPE_SCALE.meta,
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
                                    sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 500, color: 'text.secondary' }}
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
                                    fontSize: TYPE_SCALE.meta,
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
                        <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 600, color: 'text.secondary', mb: 1 }}>
                            Abstract screening criteria
                        </Typography>
                        <CriteriaTable criteria={review.criteria.abstract} />
                    </Box>
                    <Box>
                        <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 600, color: 'text.secondary', mb: 1 }}>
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
                                <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 500, color: 'text.primary' }}>
                                    {imp.name}
                                </Typography>
                                {imp.neurostoreSearchParams && (
                                    <Box
                                        component="code"
                                        sx={{
                                            display: 'block',
                                            fontSize: TYPE_SCALE.meta,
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
                                    fontSize: TYPE_SCALE.meta,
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
    );
};

export default MethodSection;
