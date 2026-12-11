import { ChevronLeft, ChevronRight } from '@mui/icons-material';
import { Box, IconButton, Typography, useMediaQuery } from '@mui/material';
import useLandingBrainMaps, { LandingBrainMap } from 'pages/LandingPage/hooks/useLandingBrainMaps';
import { useEffect, useState } from 'react';
import LandingBrainCanvas from './LandingBrainCanvas';
import LandingBrainViewerStyles from './LandingBrainViewer.styles';

const SLIDE_INTERVAL_MS = 5500;

const isWebGL2Available = () => {
    const probe = document.createElement('canvas').getContext('webgl2');
    probe?.getExtension('WEBGL_lose_context')?.loseContext();
    return probe !== null;
};

const StaticBrainImage = () => (
    <Box
        component="img"
        sx={LandingBrainViewerStyles.staticImage}
        src="/static/brain-analysis.png"
        alt="brain-analysis"
    />
);

const LandingBrainCarousel = () => {
    const { maps, allFailed, isLoading } = useLandingBrainMaps();
    const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
    const [activeId, setActiveId] = useState<string | null>(null);
    const [unrenderableIds, setUnrenderableIds] = useState<string[]>([]);

    const renderableMaps = maps.filter((map) => !unrenderableIds.includes(map.metaAnalysisId));
    const activeIndex = Math.max(
        renderableMaps.findIndex((map) => map.metaAnalysisId === activeId),
        0
    );
    const activeMap: LandingBrainMap | undefined = renderableMaps[activeIndex];
    const nextMap: LandingBrainMap | undefined = renderableMaps[(activeIndex + 1) % renderableMaps.length];
    const autoAdvanceToId = !reduceMotion && renderableMaps.length > 1 ? nextMap?.metaAnalysisId : undefined;

    useEffect(() => {
        if (!autoAdvanceToId) return;
        const timeoutId = window.setTimeout(() => setActiveId(autoAdvanceToId), SLIDE_INTERVAL_MS);
        return () => window.clearTimeout(timeoutId);
    }, [activeMap?.metaAnalysisId, autoAdvanceToId]);

    if (allFailed || (!isLoading && renderableMaps.length === 0)) return <StaticBrainImage />;

    const showSlide = (index: number) => {
        if (renderableMaps.length === 0) return;
        setActiveId(renderableMaps[(index + renderableMaps.length) % renderableMaps.length].metaAnalysisId);
    };

    const markUnrenderable = (metaAnalysisId: string) =>
        setUnrenderableIds((current) => (current.includes(metaAnalysisId) ? current : [...current, metaAnalysisId]));

    return (
        <Box sx={LandingBrainViewerStyles.carousel}>
            <Box sx={LandingBrainViewerStyles.viewport}>
                {activeMap ? (
                    <LandingBrainCanvas
                        map={activeMap}
                        spin={!reduceMotion}
                        onError={() => markUnrenderable(activeMap.metaAnalysisId)}
                    />
                ) : (
                    <Box sx={LandingBrainViewerStyles.loading}>Loading map…</Box>
                )}
                <IconButton
                    aria-label="Previous brain map"
                    onClick={() => showSlide(activeIndex - 1)}
                    disabled={renderableMaps.length === 0}
                    size="small"
                    sx={[LandingBrainViewerStyles.arrow, { left: 8 }]}
                >
                    <ChevronLeft />
                </IconButton>
                <IconButton
                    aria-label="Next brain map"
                    onClick={() => showSlide(activeIndex + 1)}
                    disabled={renderableMaps.length === 0}
                    size="small"
                    sx={[LandingBrainViewerStyles.arrow, { right: 8 }]}
                >
                    <ChevronRight />
                </IconButton>
            </Box>
            <Box sx={LandingBrainViewerStyles.dots}>
                {renderableMaps.map((map, index) => (
                    <Box
                        key={map.metaAnalysisId}
                        component="button"
                        type="button"
                        aria-label={`Show map for ${map.label}`}
                        onClick={() => showSlide(index)}
                        sx={[LandingBrainViewerStyles.dot, index === activeIndex && LandingBrainViewerStyles.activeDot]}
                    />
                ))}
            </Box>
            <Typography data-testid="landing-brain-label" sx={LandingBrainViewerStyles.label}>
                {activeMap?.label}
            </Typography>
        </Box>
    );
};

const LandingBrainViewer = () => {
    const [webGL2Available] = useState(isWebGL2Available);
    return webGL2Available ? <LandingBrainCarousel /> : <StaticBrainImage />;
};

export default LandingBrainViewer;
