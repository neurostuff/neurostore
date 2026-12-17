import { useAuth0 } from '@auth0/auth0-react';
import { Edit as EditIcon } from '@mui/icons-material';
import { Box, Tooltip, Typography } from '@mui/material';
import { IDecisionEdit, TDecisionEditKind } from 'hooks/decisionEdits/decisionEdits.helpers';
import { describeDecision } from 'hooks/decisionEdits/decisionEdits.records';

const formatDate = (iso: string) => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime())
        ? iso
        : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};

/**
 * Marks a tool's decision that Compose now holds differently (neurostore ADR 0026):
 * "Changed in Compose by you on <date>: <tool's decision> → <decision now>". A change an agent
 * recorded says so. Without a record of who made the change (a script, or a record that was
 * lost), it says so; to someone who cannot read the records (only the owner can), it says
 * nothing of who.
 */
const ChangedInCompose = ({
    kind,
    from,
    to,
    record,
    recordsReadable = true,
    sx,
}: {
    kind: TDecisionEditKind;
    /** The tool's decision, as a value or in words. */
    from: Record<string, unknown> | string | null | undefined;
    /** The decision Compose holds now, as a value or in words. */
    to: Record<string, unknown> | string | null | undefined;
    /** The record behind the value Compose holds, if there is one (recordFor). */
    record?: IDecisionEdit;
    /** Whether the viewer can read the records at all; when not, who and when go unsaid. */
    recordsReadable?: boolean;
    sx?: object;
}) => {
    const { user } = useAuth0();
    const words = (value: typeof from) => (typeof value === 'string' ? value : describeDecision(kind, value));
    const change = `${words(from)} → ${words(to)}`;
    let text: string;
    if (record) {
        const person = record.user_id && user?.sub && record.user_id === user.sub ? 'you' : record.username || 'the owner';
        const who = record.channel && record.channel !== 'browser' ? `an agent for ${person}` : person;
        text = `Changed in Compose by ${who} on ${formatDate(record.created_at)}: ${change}`;
    } else if (recordsReadable) {
        text = `Changed in Compose (who and when not recorded): ${change}`;
    } else {
        text = `Changed in Compose: ${change}`;
    }

    const label = (
        <Box
            component="span"
            data-testid="changed-in-compose"
            sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, color: 'warning.dark', ...sx }}
        >
            <EditIcon sx={{ fontSize: '0.9rem' }} />
            <Typography component="span" variant="caption">
                {text}
            </Typography>
        </Box>
    );

    return record?.note ? <Tooltip title={record.note}>{label}</Tooltip> : label;
};

export default ChangedInCompose;
