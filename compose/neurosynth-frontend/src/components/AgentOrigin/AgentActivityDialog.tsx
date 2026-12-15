import { Dialog, DialogContent, DialogTitle, List, ListItem, ListItemText, Typography } from '@mui/material';
import { agentLabel, toolOf } from 'components/AgentOrigin/agentRegistry';
import { useProjectAgentPushes } from 'hooks/agentActivity/useAgentActivity';

/** The owner's agent pushes to a project, newest first (from GET /agent-activity, ADR 0025). */
const AgentActivityDialog = ({
    projectId,
    open,
    onClose,
}: {
    projectId: string;
    open: boolean;
    onClose: () => void;
}) => {
    const { data: pushes, isLoading, isError } = useProjectAgentPushes(projectId, open);

    return (
        <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
            <DialogTitle>Agent activity</DialogTitle>
            <DialogContent>
                {isLoading && <Typography color="text.secondary">Loading…</Typography>}
                {isError && <Typography color="error">Could not load this project's agent activity.</Typography>}
                {pushes && pushes.length === 0 && (
                    <Typography color="text.secondary">No agent activity recorded for this project.</Typography>
                )}
                <List dense>
                    {(pushes ?? []).map((push, i) => {
                        const who = [
                            agentLabel(push.agent?.name),
                            push.tool &&
                                `using ${toolOf(push.tool.name)?.label}${push.tool.version ? ` ${push.tool.version}` : ''}`,
                        ]
                            .filter(Boolean)
                            .join(' ');
                        const when = push.at ? new Date(push.at).toLocaleString() : 'Unknown time';
                        const writes = [
                            `${push.writes.compose} in Compose`,
                            push.writes.store ? `${push.writes.store} in NeuroStore` : undefined,
                        ]
                            .filter(Boolean)
                            .join(', ');
                        return (
                            <ListItem key={push.pushId ?? i} disableGutters>
                                <ListItemText
                                    primary={`${when} — ${who || 'AI agent'}`}
                                    secondary={`${writes} write${push.writes.compose + push.writes.store === 1 ? '' : 's'} · Agent and tool names are client-reported.`}
                                />
                            </ListItem>
                        );
                    })}
                </List>
            </DialogContent>
        </Dialog>
    );
};

export default AgentActivityDialog;
