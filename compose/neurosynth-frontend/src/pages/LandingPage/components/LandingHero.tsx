import { useAuth0 } from '@auth0/auth0-react';
import { Box, Chip, Typography, useMediaQuery, useTheme } from '@mui/material';
import NeurosynthActivitySummary from 'components/NeurosynthActivitySummary';
import useAuthenticate from 'hooks/useAuthenticate';
import { EXPLORE_SEARCH_ENABLED, HUB_SECTIONS } from 'pages/LandingPage/LandingPage.consts';
import { HubDestination } from 'pages/LandingPage/LandingPage.types';
import { Fragment } from 'react';
import { useNavigate } from 'react-router-dom';
import LandingBrainViewer from './LandingBrainViewer';
import LandingHeroStyles from './LandingHero.styles';
import LandingSearchBar from './LandingSearchBar';

const DestinationTile = ({ destination }: { destination: HubDestination }) => {
    const { isAuthenticated } = useAuth0();
    const { handleLogin } = useAuthenticate();
    const navigate = useNavigate();
    const { tint, Icon } = destination;
    const isLive = destination.status === 'live';

    const handleClick = () => {
        if (destination.status !== 'live') return;
        if (destination.requiresLogin && !isAuthenticated) handleLogin();
        else navigate(destination.href);
    };

    return (
        <Box
            component="button"
            type="button"
            disabled={!isLive}
            onClick={handleClick}
            sx={[
                LandingHeroStyles.tile,
                { backgroundColor: `${tint}1f`, borderColor: `${tint}3d` },
                isLive
                    ? { '&:hover': { backgroundColor: `${tint}33`, borderColor: `${tint}70` } }
                    : LandingHeroStyles.tileDisabled,
            ]}
        >
            <Box sx={{ color: tint, display: 'flex', paddingTop: '1px' }}>
                <Icon fontSize="small" />
            </Box>
            <Box sx={{ minWidth: 0 }}>
                <Box sx={LandingHeroStyles.tileLabelRow}>
                    <Typography sx={LandingHeroStyles.tileLabel}>{destination.label}</Typography>
                    {!isLive && <Chip label="Coming soon" size="small" sx={LandingHeroStyles.comingSoonTag} />}
                </Box>
                <Typography sx={LandingHeroStyles.tileDescription}>{destination.description}</Typography>
            </Box>
        </Box>
    );
};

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

                {EXPLORE_SEARCH_ENABLED && <LandingSearchBar />}

                <Box sx={LandingHeroStyles.stats}>
                    <NeurosynthActivitySummary />
                </Box>

                <Box sx={LandingHeroStyles.sections}>
                    {HUB_SECTIONS.map((section) => (
                        <Fragment key={section.id}>
                            <Typography sx={[LandingHeroStyles.sectionTitle, { borderColor: section.tint }]}>
                                {section.title}
                            </Typography>
                            <Box sx={LandingHeroStyles.sectionTiles}>
                                {section.destinations.map((destination) => (
                                    <DestinationTile key={destination.id} destination={destination} />
                                ))}
                            </Box>
                        </Fragment>
                    ))}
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
