import { Box, Link, Typography } from '@mui/material';
import { TYPE_SCALE } from 'global.styles';
import { useGetExtractionSummary, useGetMetaAnalysesByIds } from 'hooks';
import { ISynthesizerReview } from 'hooks/projects/Project.types';
import useGetCurationSummary from 'hooks/useGetCurationSummary';
import { MetaAnalysisReturn } from 'neurosynth-compose-typescript-sdk';
import { useMemo } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
    useProjectExtractionStudysetId,
    useProjectId,
    useProjectMetaAnalyses,
    useProjectMetaAnalysisCanEdit,
} from 'stores/projects/ProjectStore';
import { formatCount, SURFACE_SX } from './ProjectReview.helpers';
import { IUnifiedSelectionRow, IStudySelectionFunnel } from './ProjectReview.model';
import { StatusCell } from './ProjectReviewParts';

const ProjectStatusSection = ({
    review,
    funnel,
    selectionRows,
}: {
    review?: ISynthesizerReview;
    funnel: IStudySelectionFunnel;
    selectionRows: IUnifiedSelectionRow[];
}) => {
    const projectId = useProjectId();
    const studysetId = useProjectExtractionStudysetId();
    const metaAnalysesTabEnabled = useProjectMetaAnalysisCanEdit();
    const projectMetaAnalyses = useProjectMetaAnalyses() || [];
    const curationSummary = useGetCurationSummary();
    const extractionSummary = useGetExtractionSummary(projectId);

    const metaAnalysisIds = useMemo(() => {
        if (!projectMetaAnalyses.length) return [];
        if (typeof projectMetaAnalyses[0] === 'string') return projectMetaAnalyses as string[];
        return (projectMetaAnalyses as MetaAnalysisReturn[]).map((ma) => ma.id).filter((id): id is string => !!id);
    }, [projectMetaAnalyses]);
    const { data: metaAnalyses = [] } = useGetMetaAnalysesByIds(metaAnalysisIds);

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

    return (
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
                            fontSize: TYPE_SCALE.heading,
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
                                fontSize: TYPE_SCALE.body,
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
                            fontSize: TYPE_SCALE.meta,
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
                                            fontSize: TYPE_SCALE.body,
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
                                            fontSize: TYPE_SCALE.meta,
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
                                            fontSize: TYPE_SCALE.meta,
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
                                                fontSize: TYPE_SCALE.meta,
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
                        <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', mb: 0.25 }}>
                            Curation
                        </Typography>
                        <Typography
                            sx={{
                                fontSize: TYPE_SCALE.body,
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
                        <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', mb: 0.25 }}>
                            Extraction
                        </Typography>
                        <Typography
                            sx={{
                                fontSize: TYPE_SCALE.body,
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
                        <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', mb: 0.25 }}>
                            Meta-analyses
                        </Typography>
                        <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 600, color: 'text.primary' }}>
                            {review?.targets.length
                                ? `${formatCount(review.targets.length)} planned`
                                : 'None created yet'}
                        </Typography>
                    </Box>
                </Box>
            )}
        </Box>
    );
};

export default ProjectStatusSection;
