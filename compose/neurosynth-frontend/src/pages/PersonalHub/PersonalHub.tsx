import { Box } from '@mui/material';
import HubSections from 'pages/LandingPage/components/HubSections';
import LandingSearchBar from 'pages/LandingPage/components/LandingSearchBar';
import { EXPLORE_SEARCH_ENABLED } from 'pages/LandingPage/LandingPage.consts';
import RecentMetaAnalyses from 'pages/PersonalHub/components/RecentMetaAnalyses';
import RecentProjects from 'pages/PersonalHub/components/RecentProjects';
import PersonalHubStyles from './PersonalHub.styles';

const PersonalHub = () => (
    <Box sx={PersonalHubStyles.page}>
        <RecentProjects />
        <RecentMetaAnalyses />

        {EXPLORE_SEARCH_ENABLED && (
            <Box sx={PersonalHubStyles.search}>
                <LandingSearchBar />
            </Box>
        )}

        <HubSections tone="light" />
    </Box>
);

export default PersonalHub;
