import { Box, Link, Stack, Typography } from '@mui/material';
import { TYPE_SCALE } from 'global.styles';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useProjectId } from 'stores/projects/ProjectStore';
import { formatCount, SURFACE_SX } from './ProjectReview.helpers';
import { IFunnelStage, IStudySelectionFunnel } from './ProjectReview.model';

const MAX_VISIBLE_REASONS = 5;

const formatPercent = (part: number, total: number) => {
    if (!total) return '';
    const pct = (part / total) * 100;
    if (pct > 0 && pct < 1) return '<1%';
    return `${Math.round(pct)}%`;
};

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
                            fontSize: TYPE_SCALE.meta,
                            fontWeight: 600,
                            color: stage.isFinal ? 'primary.dark' : 'text.secondary',
                        }}
                    >
                        {stage.label}
                    </Typography>
                    {totalRecords > 0 && (
                        <Typography
                            sx={{
                                fontSize: TYPE_SCALE.meta,
                                color: 'text.secondary',
                                fontVariantNumeric: 'tabular-nums',
                            }}
                        >
                            {formatPercent(stage.count, totalRecords)}
                        </Typography>
                    )}
                </Box>
                <Typography
                    sx={{
                        fontSize: TYPE_SCALE.heading,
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
                            fontSize: TYPE_SCALE.meta,
                            fontWeight: 600,
                            color: 'text.primary',
                            fontVariantNumeric: 'tabular-nums',
                        }}
                    >
                        {stage.branchTitle}
                    </Typography>
                )}
                {stage.branchSubtitle && (
                    <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>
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
                                            fontSize: TYPE_SCALE.meta,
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
                                            fontSize: TYPE_SCALE.meta,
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
                        sx={{
                            alignSelf: 'flex-start',
                            fontSize: TYPE_SCALE.meta,
                            fontWeight: 500,
                            textDecoration: 'none',
                        }}
                    >
                        Show {hiddenCount} more {hiddenCount === 1 ? 'reason' : 'reasons'}
                    </Link>
                )}

                {stage.unavailableCount || stage.noCoordsCount || stage.pendingCount ? (
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, mt: 0.25 }}>
                        {!!stage.unavailableCount && (
                            <Typography
                                sx={{
                                    fontSize: TYPE_SCALE.meta,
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
                                    fontSize: TYPE_SCALE.meta,
                                    color: 'text.secondary',
                                    fontVariantNumeric: 'tabular-nums',
                                }}
                            >
                                Eligible, no coordinates available: <strong>{formatCount(stage.noCoordsCount)}</strong>
                            </Typography>
                        )}
                        {!!stage.pendingCount && (
                            <Typography
                                sx={{
                                    fontSize: TYPE_SCALE.meta,
                                    color: 'warning.dark',
                                    fontVariantNumeric: 'tabular-nums',
                                }}
                            >
                                Pending: <strong>{formatCount(stage.pendingCount)}</strong>
                            </Typography>
                        )}
                    </Box>
                ) : null}
            </Box>
        </Box>
    );
};

const StudySelectionSection = ({ funnel }: { funnel: IStudySelectionFunnel }) => {
    const projectId = useProjectId();

    return (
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
                            fontSize: TYPE_SCALE.heading,
                            fontWeight: 600,
                            letterSpacing: '-0.015em',
                            color: 'text.primary',
                        }}
                    >
                        Study selection
                    </Typography>
                    {funnel.workflow !== 'empty' && (
                        <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>
                            {funnel.workflow === 'simple' ? 'Single-stage workflow' : 'PRISMA workflow'}
                        </Typography>
                    )}
                </Box>

                <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 2, flexWrap: 'wrap' }}>
                    {funnel.overrideCount > 0 && funnel.agentIncludedCount !== undefined && (
                        <Typography
                            data-testid="funnel-override-note"
                            sx={{
                                fontSize: TYPE_SCALE.meta,
                                color: 'warning.dark',
                                fontWeight: 500,
                                fontVariantNumeric: 'tabular-nums',
                            }}
                        >
                            Synthesizer included {formatCount(funnel.agentIncludedCount)}. After{' '}
                            {formatCount(funnel.overrideCount)} {funnel.overrideCount === 1 ? 'override' : 'overrides'},{' '}
                            {formatCount(funnel.includedCount)} {funnel.includedCount === 1 ? 'is' : 'are'} included.
                        </Typography>
                    )}
                    {funnel.totalRecords > 0 && (
                        <Typography
                            sx={{
                                fontSize: TYPE_SCALE.meta,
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
                <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>
                    This project has no curated studies yet.{' '}
                    {projectId && (
                        <Link component={RouterLink} to={`/projects/${projectId}/project`}>
                            Start curation on the Project tab
                        </Link>
                    )}
                    .
                </Typography>
            )}
        </Box>
    );
};

export default StudySelectionSection;
