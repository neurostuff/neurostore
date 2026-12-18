import { SvgIconComponent } from '@mui/icons-material';

type HubDestinationDetails = {
    id: string;
    label: string;
    description: string;
    Icon: SvgIconComponent;
    tint: string;
};

type HubDestinationAction =
    | { kind: 'link'; href: string; requiresLogin: boolean }
    // Opens the new-project dialog. Creating a project always needs a signed-in user.
    | { kind: 'new-project' };

export type HubDestination = HubDestinationDetails &
    ({ status: 'live'; action: HubDestinationAction } | { status: 'coming-soon' });

export type HubSection = {
    id: string;
    title: string;
    tint: string;
    destinations: HubDestination[];
};
