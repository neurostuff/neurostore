import { ChevronLeft, ChevronRight } from '@mui/icons-material';
import { Box, IconButton, Typography } from '@mui/material';
import useLandingBrainMaps from 'pages/LandingPage/hooks/useLandingBrainMaps';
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
    const { maps, allFailed } = useLandingBrainMaps();
    const [slideIndex, setSlideIndex] = useState(0);
    const [canvasFailed, setCanvasFailed] = useState(false);

    useEffect(() => {
        if (maps.length < 2) return;
        const intervalId = window.setInterval(() => setSlideIndex((index) => index + 1), SLIDE_INTERVAL_MS);
        return () => window.clearInterval(intervalId);
    }, [maps.length]);

    if (allFailed || canvasFailed) return <StaticBrainImage />;

    const activeIndex = maps.length > 0 ? slideIndex % maps.length : 0;
    const activeMap = maps[activeIndex];
    const showSlide = (index: number) => {
        if (maps.length === 0) return;
        setSlideIndex((index + maps.length) % maps.length);
    };

    return (
        <Box sx={LandingBrainViewerStyles.carousel}>
            <Box sx={LandingBrainViewerStyles.viewport}>
                {activeMap ? (
                    <LandingBrainCanvas map={activeMap} onError={() => setCanvasFailed(true)} />
                ) : (
                    <Box sx={LandingBrainViewerStyles.loading}>Loading map…</Box>
                )}
                <IconButton
                    aria-label="Previous brain map"
                    onClick={() => showSlide(activeIndex - 1)}
                    disabled={maps.length === 0}
                    size="small"
                    sx={[LandingBrainViewerStyles.arrow, { left: 8 }]}
                >
                    <ChevronLeft />
                </IconButton>
                <IconButton
                    aria-label="Next brain map"
                    onClick={() => showSlide(activeIndex + 1)}
                    disabled={maps.length === 0}
                    size="small"
                    sx={[LandingBrainViewerStyles.arrow, { right: 8 }]}
                >
                    <ChevronRight />
                </IconButton>
            </Box>
            <Box sx={LandingBrainViewerStyles.dots}>
                {maps.map((map, index) => (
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
