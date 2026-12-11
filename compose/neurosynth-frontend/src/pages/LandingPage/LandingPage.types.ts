import { SvgIconComponent } from '@mui/icons-material';

export type LandingBrainMapFile = { fileName: string; buffer: ArrayBuffer };

type HubDestinationDetails = {
    id: string;
    label: string;
    description: string;
    Icon: SvgIconComponent;
    tint: string;
};

export type HubDestination = HubDestinationDetails &
    ({ status: 'live'; href: string; requiresLogin: boolean } | { status: 'coming-soon' });

export type HubSection = {
    id: string;
    title: string;
    tint: string;
    destinations: HubDestination[];
};
