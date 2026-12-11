import {
    AutoAwesome as AutoAwesomeIcon,
    BuildCircle as BuildCircleIcon,
    CollectionsBookmark as CollectionsBookmarkIcon,
    Search as SearchIcon,
} from '@mui/icons-material';
import { HubDestination, HubSection } from 'pages/LandingPage/LandingPage.types';

export const EXPLORE_SEARCH_ENABLED = false;

export const LANDING_BRAIN_MAP_COUNT = 5;

export const LANDING_BRAIN_MAP_CONCEPTS: { label: string; metaAnalysisId: string }[] = [
    { label: 'perception', metaAnalysisId: 'SXx7F9Dgjxdo' },
    { label: 'memory', metaAnalysisId: 'LbiPwGPK59es' },
    { label: 'cognitive control', metaAnalysisId: 'ovEb6Aaz6oR7' },
    { label: 'learning', metaAnalysisId: 'XZ6KspUqKyGr' },
    { label: 'language processing', metaAnalysisId: 'ctoPd4pZ5UwJ' },
    { label: 'attention', metaAnalysisId: 'SQjKZZ9zpkd5' },
    { label: 'emotion', metaAnalysisId: 'PbtaAvtvynG3' },
    { label: 'social cognition', metaAnalysisId: 'C7kqFCUSiMVW' },
    { label: 'decision making', metaAnalysisId: 'yiJpfG5rPfZF' },
    { label: 'motor control', metaAnalysisId: 'HmXDvE6U4rgx' },
    { label: 'thought', metaAnalysisId: 'aeiBcyGtWnkQ' },
    { label: 'mental representation', metaAnalysisId: 'nBpFV38n8iwY' },
    { label: 'motivation', metaAnalysisId: '7vw5K2eoUGbG' },
    { label: 'spatial cognition', metaAnalysisId: 'gRBZQvBtwNnT' },
    { label: 'temporal cognition', metaAnalysisId: '7adXisNUpUU4' },
    { label: 'numerical cognition', metaAnalysisId: 'nQyRdEP6a93L' },
];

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
