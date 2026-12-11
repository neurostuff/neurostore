import { useAuth0 } from '@auth0/auth0-react';
import { Box, Chip, Typography } from '@mui/material';
import useAuthenticate from 'hooks/useAuthenticate';
import { HUB_SECTIONS } from 'pages/LandingPage/LandingPage.consts';
import { HubDestination } from 'pages/LandingPage/LandingPage.types';
import { Fragment } from 'react';
import { useNavigate } from 'react-router-dom';
import HubSectionsStyles from './HubSections.styles';

type HubSectionsTone = 'dark' | 'light';

const TONE_STYLES = {
    dark: {
        title: HubSectionsStyles.darkTitle,
        description: HubSectionsStyles.darkDescription,
        comingSoonTag: HubSectionsStyles.darkComingSoonTag,
        tileAlpha: { rest: '1f', border: '3d', hover: '33', hoverBorder: '70' },
        accentTints: {} as Record<string, string>,
    },
    light: {
        title: HubSectionsStyles.lightTitle,
        description: HubSectionsStyles.lightDescription,
        comingSoonTag: HubSectionsStyles.lightComingSoonTag,
        tileAlpha: { rest: '14', border: '80', hover: '29', hoverBorder: 'ff' },
        accentTints: {
            '#8ed6ff': '#0076b9',
            '#ffc27a': '#aa5c00',
            '#ff9fb8': '#df003a',
            '#d0b8ff': '#8445ff',
        } as Record<string, string>,
    },
};

const accentTint = (tone: HubSectionsTone, tint: string) => TONE_STYLES[tone].accentTints[tint] || tint;

const DestinationTile = ({ destination, tone }: { destination: HubDestination; tone: HubSectionsTone }) => {
    const { isAuthenticated } = useAuth0();
    const { handleLogin } = useAuthenticate();
    const navigate = useNavigate();
    const { tint, Icon } = destination;
    const isLive = destination.status === 'live';
    const toneStyles = TONE_STYLES[tone];
    const alpha = toneStyles.tileAlpha;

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
                HubSectionsStyles.tile,
                { backgroundColor: `${tint}${alpha.rest}`, borderColor: `${tint}${alpha.border}` },
                isLive
                    ? {
                          '&:hover': {
                              backgroundColor: `${tint}${alpha.hover}`,
                              borderColor: `${tint}${alpha.hoverBorder}`,
                          },
                      }
                    : HubSectionsStyles.tileDisabled,
            ]}
        >
            <Box sx={{ color: accentTint(tone, tint), display: 'flex', paddingTop: '1px' }}>
                <Icon fontSize="small" />
            </Box>
            <Box sx={{ minWidth: 0 }}>
                <Box sx={HubSectionsStyles.tileLabelRow}>
                    <Typography sx={[HubSectionsStyles.tileLabel, toneStyles.title]}>{destination.label}</Typography>
                    {!isLive && (
                        <Chip
                            label="Coming soon"
                            size="small"
                            sx={[HubSectionsStyles.comingSoonTag, toneStyles.comingSoonTag]}
                        />
                    )}
                </Box>
                <Typography sx={[HubSectionsStyles.tileDescription, toneStyles.description]}>
                    {destination.description}
                </Typography>
            </Box>
        </Box>
    );
};

const HubSections = ({ tone }: { tone: HubSectionsTone }) => (
    <Box sx={HubSectionsStyles.sections}>
        {HUB_SECTIONS.map((section) => (
            <Fragment key={section.id}>
                <Typography
                    sx={[
                        HubSectionsStyles.sectionTitle,
                        TONE_STYLES[tone].title,
                        { borderColor: accentTint(tone, section.tint) },
                    ]}
                >
                    {section.title}
                </Typography>
                <Box sx={HubSectionsStyles.sectionTiles}>
                    {section.destinations.map((destination) => (
                        <DestinationTile key={destination.id} destination={destination} tone={tone} />
                    ))}
                </Box>
            </Fragment>
        ))}
    </Box>
);

export default HubSections;
