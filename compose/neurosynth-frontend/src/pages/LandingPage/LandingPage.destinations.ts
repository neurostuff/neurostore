import {
    AutoAwesome as AutoAwesomeIcon,
    BuildCircle as BuildCircleIcon,
    CollectionsBookmark as CollectionsBookmarkIcon,
    Search as SearchIcon,
} from '@mui/icons-material';

export type HubDestination = {
    id: string;
    label: string;
    short: string;
    Icon: typeof SearchIcon;
    // Light accent that reads on the blue hero.
    tint: string;
    // null means the destination is coming soon.
    href: string | null;
    requiresLogin: boolean;
};

export type HubSection = {
    id: string;
    title: string;
    destinations: HubDestination[];
};

const explore: HubDestination = {
    id: 'explore',
    label: 'Explore meta-analyses',
    short: 'Search by concept or term',
    Icon: SearchIcon,
    tint: '#8ed6ff',
    href: null,
    requiresLogin: false,
};

const composeManual: HubDestination = {
    id: 'compose-manual',
    label: 'Compose it yourself',
    short: 'Custom, rigorous, PRISMA-compliant',
    Icon: BuildCircleIcon,
    tint: '#ffc27a',
    href: '/projects',
    requiresLogin: true,
};

const composeWithAgent: HubDestination = {
    id: 'compose-agent',
    label: 'Build one with Synthesizer',
    short: 'Our plugin, your agent',
    Icon: AutoAwesomeIcon,
    tint: '#ff9fb8',
    href: null,
    requiresLogin: false,
};

const dataStories: HubDestination = {
    id: 'data-stories',
    label: 'Data stories',
    short: 'Browse data stories',
    Icon: CollectionsBookmarkIcon,
    tint: '#d0b8ff',
    href: null,
    requiresLogin: false,
};

export const HUB_SECTIONS: HubSection[] = [
    { id: 'explore', title: 'Explore meta-analyses', destinations: [explore] },
    { id: 'create', title: 'Create a meta-analysis', destinations: [composeManual, composeWithAgent] },
    { id: 'data-stories', title: 'Data stories', destinations: [dataStories] },
];
