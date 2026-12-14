import {
    AutoAwesome as AutoAwesomeIcon,
    BuildCircle as BuildCircleIcon,
    CollectionsBookmark as CollectionsBookmarkIcon,
    Search as SearchIcon,
} from '@mui/icons-material';
import { HubDestination, HubSection } from 'components/Hub/Hub.types';

export const EXPLORE_SEARCH_ENABLED = false;

const EXPLORE_DESTINATION: HubDestination = {
    id: 'explore',
    label: 'Explore meta-analyses',
    description: 'Search by concept or term',
    Icon: SearchIcon,
    tint: '#8ed6ff',
    status: 'coming-soon',
};

const COMPOSE_MANUAL_DESTINATION: HubDestination = {
    id: 'compose-manual',
    label: 'Compose it yourself',
    description: 'Custom, rigorous, PRISMA-compliant',
    Icon: BuildCircleIcon,
    tint: '#ffc27a',
    status: 'live',
    href: '/projects',
    requiresLogin: true,
};

// Also marks the projects Synthesizer made (ProjectOriginChip) and its page.
export const SYNTHESIZER_TINT = '#ff9fb8';

const COMPOSE_WITH_AGENT_DESTINATION: HubDestination = {
    id: 'compose-agent',
    label: 'Build one with Synthesizer',
    description: 'Our plugin, your agent',
    Icon: AutoAwesomeIcon,
    tint: SYNTHESIZER_TINT,
    status: 'live',
    href: '/synthesizer',
    requiresLogin: false,
};

const DATA_STORIES_DESTINATION: HubDestination = {
    id: 'data-stories',
    label: 'Data stories',
    description: 'Browse data stories',
    Icon: CollectionsBookmarkIcon,
    tint: '#d0b8ff',
    status: 'coming-soon',
};

export const HUB_SECTIONS: HubSection[] = [
    { id: 'explore', title: 'Explore meta-analyses', tint: '#8ed6ff', destinations: [EXPLORE_DESTINATION] },
    {
        id: 'create',
        title: 'Create a meta-analysis',
        tint: '#ffc27a',
        destinations: [COMPOSE_MANUAL_DESTINATION, COMPOSE_WITH_AGENT_DESTINATION],
    },
    { id: 'data-stories', title: 'Data stories', tint: '#d0b8ff', destinations: [DATA_STORIES_DESTINATION] },
];
