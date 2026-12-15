import { useAuth0 } from '@auth0/auth0-react';
import EditIcon from '@mui/icons-material/Edit';
import { Box, Tooltip, Typography } from '@mui/material';
import { describeDecision, IStandingEdit } from 'hooks/decisionEdits/decisionEdits.standing';

const formatDate = (iso: string) => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime())
        ? iso
        : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};

/**
 * Marks a tool's decision that the owner changed in Compose (neurostore ADR 0026):
 * "Changed in Compose by you on <date>: <tool's decision> → <decision now>".
 */
const ChangedInCompose = ({ edit, sx }: { edit: IStandingEdit; sx?: object }) => {
    const { user } = useAuth0();
    const who = edit.userId && user?.sub && edit.userId === user.sub ? 'you' : 'the owner';
    const text = `Changed in Compose by ${who} on ${formatDate(edit.at)}: ${describeDecision(
        edit.kind,
        edit.from
    )} → ${describeDecision(edit.kind, edit.to)}`;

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

    return edit.note ? <Tooltip title={edit.note}>{label}</Tooltip> : label;
};

export default ChangedInCompose;
