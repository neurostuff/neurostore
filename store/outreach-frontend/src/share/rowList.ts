import type { MouseEvent } from 'react';
import type { Alerts } from './alerts';
import type { Group } from './grouping';
import type { MapType, ShareView } from './types';

/** What every row of one list has in common. */
export interface RowListProps {
    from: string | null;
    view: ShareView;
    folder: string;
    disabled: boolean;
    loadingId: string | null;
    alerts: Alerts;
    /** Open the move menu for these maps: one map, or a whole group. */
    onMenu: (event: MouseEvent<HTMLElement>, group: Group, from: string | null, single: boolean) => void;
    onKind: (id: string, type: MapType) => void;
    /** Take these maps off the analysis they are on. */
    onUnassign: (group: Group, from: string) => void;
    /** The author's answers to the suggestions among these maps, on the analysis they sit on. */
    onConfirm: (group: Group, key: string) => void;
    onReject: (group: Group, key: string) => void;
}
