import { Box } from '@mui/material';
import HubSections from 'pages/LandingPage/components/HubSections';
import LandingSearchBar from 'pages/LandingPage/components/LandingSearchBar';
import { EXPLORE_SEARCH_ENABLED } from 'pages/LandingPage/LandingPage.consts';
import RecentMetaAnalyses from 'pages/PersonalHub/components/RecentMetaAnalyses';
import RecentProjects from 'pages/PersonalHub/components/RecentProjects';
import PersonalHubStyles from './PersonalHub.styles';
import { usePageMetadata } from '../../../seo/hooks';

const PersonalHub = () => {
    usePageMetadata({
        title: 'Home | Neurosynth Compose',
        description: 'Pick up your recent projects and meta-analyses, or start a new one.',
        canonicalPath: '/',
    });

    return (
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
};

export default PersonalHub;
