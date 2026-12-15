import { useAuth0 } from '@auth0/auth0-react';
import EditIcon from '@mui/icons-material/Edit';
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
 * "Changed in Compose by you on <date>: <tool's decision> → <decision now>". Without a record
 * of who made the change (a script, or a record that was lost), it says so.
 */
const ChangedInCompose = ({
    kind,
    from,
    to,
    record,
    sx,
}: {
    kind: TDecisionEditKind;
    /** The tool's decision. */
    from: Record<string, unknown> | null | undefined;
    /** The decision Compose holds now. */
    to: Record<string, unknown> | null | undefined;
    /** The record behind the value Compose holds, if there is one (recordFor). */
    record?: IDecisionEdit;
    sx?: object;
}) => {
    const { user } = useAuth0();
    const change = `${describeDecision(kind, from)} → ${describeDecision(kind, to)}`;
    let text: string;
    if (record) {
        const who = record.user_id && user?.sub && record.user_id === user.sub ? 'you' : record.username || 'the owner';
        text = `Changed in Compose by ${who} on ${formatDate(record.created_at)}: ${change}`;
    } else {
        text = `Changed in Compose (who and when not recorded): ${change}`;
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
