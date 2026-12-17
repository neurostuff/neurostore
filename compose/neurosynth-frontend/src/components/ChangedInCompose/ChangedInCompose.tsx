import { useAuth0 } from '@auth0/auth0-react';
import { Edit as EditIcon } from '@mui/icons-material';
import { Box, Tooltip, Typography } from '@mui/material';
import { IDecisionEdit, TDecisionEditKind } from 'hooks/decisionEdits/decisionEdits.helpers';
import { describeDecision } from 'hooks/decisionEdits/decisionEdits.records';

export const formatShortDate = (iso: string) => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    const sameYear = date.getFullYear() === new Date().getFullYear();
    return date.toLocaleDateString(
        undefined,
        sameYear ? { month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short', day: 'numeric' }
    );
};

export const formatActor = (record: IDecisionEdit, currentUserSub?: string): string => {
    const person =
        record.user_id && currentUserSub && record.user_id === currentUserSub ? 'you' : record.username || 'the owner';
    return record.channel && record.channel !== 'browser' ? `an agent for ${person}` : person;
};

const ChangedInCompose = ({
    kind,
    from,
    to,
    record,
    recordsReadable = true,
    showTransition = false,
    sx,
}: {
    kind: TDecisionEditKind;
    from?: Record<string, unknown> | string | null;
    to?: Record<string, unknown> | string | null;
    record?: IDecisionEdit;
    recordsReadable?: boolean;
    showTransition?: boolean;
    sx?: object;
}) => {
    const { user } = useAuth0();
    const words = (value: typeof from) => (typeof value === 'string' ? value : describeDecision(kind, value));

    let text: string;
    if (record && recordsReadable) {
        const who = formatActor(record, user?.sub);
        text = `Overridden by ${who} · ${formatShortDate(record.created_at)}`;
    } else {
        text = 'Overridden';
    }

    if (showTransition && from !== undefined && to !== undefined) {
        text = `${text}: ${words(from)} → ${words(to)}`;
    }

    const label = (
        <Box
            component="span"
            data-testid="changed-in-compose"
            sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, color: 'warning.dark', ...sx }}
        >
            <EditIcon sx={{ fontSize: '0.85rem' }} />
            <Typography component="span" sx={{ fontSize: '0.8125rem', fontWeight: 500, lineHeight: 1.35 }}>
                {text}
            </Typography>
        </Box>
    );

    return record?.note ? <Tooltip title={record.note}>{label}</Tooltip> : label;
};

export default ChangedInCompose;
