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

/**
 * Marks a decision that was overridden from its original value (neurostore ADR 0026):
 * - "Overridden by you · Dec 17" for the owner
 * - "Overridden by <name> · Dec 17" for collaborators/admins
 * - "Overridden" to viewers who cannot read edit records (or when no record was captured)
 */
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
    /** The original decision, as a value or in words. */
    from?: Record<string, unknown> | string | null;
    /** The decision Compose holds now, as a value or in words. */
    to?: Record<string, unknown> | string | null;
    /** The record behind the value Compose holds, if there is one (recordFor). */
    record?: IDecisionEdit;
    /** Whether the viewer can read the records at all; when not, who and when go unsaid. */
    recordsReadable?: boolean;
    /** Optional: append the "from -> to" summary when displayed outside a row that already shows both. */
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
