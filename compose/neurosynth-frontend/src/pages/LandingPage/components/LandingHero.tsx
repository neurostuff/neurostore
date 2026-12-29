import { Box, Typography, useMediaQuery, useTheme } from '@mui/material';
import NeurosynthActivitySummary from 'components/NeurosynthActivitySummary';
import { EXPLORE_SEARCH_ENABLED } from 'components/Hub/Hub.consts';
import HubSections from 'components/Hub/HubSections';
import LandingBrainViewer from './LandingBrainViewer';
import LandingHeroStyles from './LandingHero.styles';
import HubSearchBar from 'components/Hub/HubSearchBar';

const LandingHero = () => {
    const theme = useTheme();
    const showBrainViewer = useMediaQuery(theme.breakpoints.up('md'));

    return (
        <Box sx={LandingHeroStyles.hero}>
            <Box sx={LandingHeroStyles.textColumn}>
                <Typography variant="h1" sx={LandingHeroStyles.title}>
                    Welcome to neurosynth compose
                </Typography>
                <Typography variant="h5" sx={LandingHeroStyles.subtitle}>
                    A free and open platform for neuroimaging meta-analysis
                </Typography>

                {EXPLORE_SEARCH_ENABLED && <HubSearchBar />}

                <Box sx={LandingHeroStyles.stats}>
                    <NeurosynthActivitySummary />
                </Box>

                <Box sx={LandingHeroStyles.sections}>
                    <HubSections tone="dark" />
                </Box>
            </Box>

            {showBrainViewer && (
                <Box sx={LandingHeroStyles.brainColumn}>
                    <Box sx={{ width: '80%' }}>
                        <LandingBrainViewer />
                    </Box>
                </Box>
            )}
        </Box>
    );
};

export default LandingHero;
