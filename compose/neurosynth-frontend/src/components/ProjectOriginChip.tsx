import { Chip, ChipProps, Tooltip } from '@mui/material';
import { agentLabel, GENERIC_AGENT, toolOf } from 'components/AgentOrigin/agentRegistry';
import AgentActivityDialog from 'components/AgentOrigin/AgentActivityDialog';
import { IAgentActivityEntry, IAgentActivitySummary } from 'hooks/agentActivity/useAgentActivity';
import { IProjectOrigin } from 'hooks/projects/Project.types';
import { useState } from 'react';

const CHANNELS: Record<IAgentActivityEntry['channel'], string> = {
    'agent-app': 'through agent sign-in',
    'on-behalf-of': 'through a connected app',
    'api-key': 'with an API key',
};

const day = (at?: string | null) => {
    const date = at ? new Date(at) : undefined;
    return date && !isNaN(date.getTime()) ? date.toLocaleDateString() : undefined;
};

const versioned = (declared?: { name: string; version?: string | null } | null) => {
    const tool = toolOf(declared?.name);
    if (!tool) return undefined;
    return declared?.version ? `${tool.label} ${declared.version}` : tool.label;
};

const TINT_ALPHA = { fill: '1f', border: '70' } as const;

interface IPushOrigin {
    agent?: string;
    tool?: string;
    toolKey?: string;
    channel?: IAgentActivityEntry['channel'];
    first?: string;
    last?: string;
    pushes?: number;
    judges?: string;
    reported: boolean;
}

const fromActivity = (summary: IAgentActivitySummary, origin: IProjectOrigin | undefined): IPushOrigin => {
    const first = summary.first;
    return {
        agent: agentLabel(first.agent?.name),
        tool: versioned(first.tool),
        toolKey: first.tool?.name,
        channel: first.channel,
        first: day(first.at),
        last: summary.last.at !== first.at ? day(summary.last.at) : undefined,
        pushes: summary.pushes,
        judges: origin?.judges?.model || undefined,
        reported: true,
    };
};

const fromOriginBeforeActivityLog = (origin: IProjectOrigin | undefined): IPushOrigin | undefined => {
    if (!origin || !toolOf(origin.source)) return undefined;
    return {
        agent: agentLabel(origin.agent),
        tool: toolOf(origin.source)?.label,
        toolKey: origin.source,
        first: day(origin.pushed_at),
        judges: origin.judges?.model || undefined,
        reported: false,
    };
};

const pushOrigin = (summary: IAgentActivitySummary | null, origin: IProjectOrigin | undefined) =>
    summary ? fromActivity(summary, origin) : fromOriginBeforeActivityLog(origin);

const describeOrigin = (pushed: IPushOrigin): string => {
    const who = [pushed.agent && `by ${pushed.agent}`, pushed.tool && `using ${pushed.tool}`].filter(Boolean).join(' ');
    const parts = [`Pushed ${who || 'by an agent'}${pushed.first ? ` on ${pushed.first}` : ''}.`];
    if (pushed.reported && who) parts.push('The agent reported these names.');
    if (pushed.channel) parts.push(`The agent signed in as the project owner ${CHANNELS[pushed.channel]}.`);
    if (pushed.judges) parts.push(`Judged by ${pushed.judges}.`);
    if (pushed.last) parts.push(`Last pushed on ${pushed.last}.`);
    return parts.join(' ');
};

const ProjectOriginChip = ({
    summary,
    origin,
    projectId,
    showActivity = false,
    ...chipProps
}: {
    summary: IAgentActivitySummary | null;
    origin?: IProjectOrigin;
    projectId?: string;
    showActivity?: boolean;
} & ChipProps) => {
    const [open, setOpen] = useState(false);
    const pushed = pushOrigin(summary, origin);
    if (!pushed) return null;
    const canOpen = showActivity && !!projectId;

    const tool = toolOf(pushed.toolKey);
    const { Icon, tint } = tool ?? GENERIC_AGENT;
    const label = tool?.label ?? pushed.agent ?? GENERIC_AGENT.label;

    return (
        <>
            <Tooltip title={describeOrigin(pushed)} placement="top">
                <Chip
                    label={label}
                    icon={<Icon />}
                    variant="outlined"
                    size="small"
                    onClick={canOpen ? () => setOpen(true) : undefined}
                    {...chipProps}
                    sx={{
                        backgroundColor: `${tint}${TINT_ALPHA.fill}`,
                        borderColor: `${tint}${TINT_ALPHA.border}`,
                        '.MuiChip-icon': { color: tint },
                        ...chipProps.sx,
                    }}
                />
            </Tooltip>
            {canOpen && <AgentActivityDialog projectId={projectId} open={open} onClose={() => setOpen(false)} />}
        </>
    );
};

export default ProjectOriginChip;
