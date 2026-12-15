import {
    AutoAwesome as AutoAwesomeIcon,
    BuildCircle as BuildCircleIcon,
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

const COMPOSE_WITH_AGENT_DESTINATION: HubDestination = {
    id: 'compose-agent',
    label: 'Build one with Synthesizer',
    description: 'Our plugin, your agent',
    Icon: AutoAwesomeIcon,
    tint: '#ff9fb8',
    status: 'coming-soon',
};

export const HUB_SECTIONS: HubSection[] = [
    // Broader than its one destination: decoding and location search will join it.
    { id: 'explore', title: 'Explore the literature', tint: '#8ed6ff', destinations: [EXPLORE_DESTINATION] },
    {
        id: 'create',
        title: 'Create a meta-analysis',
        tint: '#ffc27a',
        destinations: [COMPOSE_MANUAL_DESTINATION, COMPOSE_WITH_AGENT_DESTINATION],
    },
];
