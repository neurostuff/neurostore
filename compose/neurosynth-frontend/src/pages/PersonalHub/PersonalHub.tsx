import { Box } from '@mui/material';
import HubSections from 'components/Hub/HubSections';
import HubSearchBar from 'components/Hub/HubSearchBar';
import { EXPLORE_SEARCH_ENABLED } from 'components/Hub/Hub.consts';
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
                    <HubSearchBar />
                </Box>
            )}

            <HubSections tone="light" />
        </Box>
    );
};

export default PersonalHub;
