import { Chip, ChipProps, Tooltip } from '@mui/material';
import { agentLabel, GENERIC_AGENT, toolOf } from 'components/AgentOrigin/agentRegistry';
import AgentActivityDialog from 'components/AgentOrigin/AgentActivityDialog';
import {
    IAgentActivityEntry,
    IAgentActivitySummary,
    useAgentActivitySummary,
} from 'hooks/agentActivity/useAgentActivity';
import { IProjectOrigin } from 'hooks/projects/Project.types';
import { useState } from 'react';

const CHANNELS: Record<IAgentActivityEntry['channel'], string> = {
    'agent-app': 'through the agent sign-in',
    'on-behalf-of': 'through a connector acting for its owner',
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

interface IOriginView {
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

/** The server's record first; for a project pushed before it existed, what Synthesizer wrote. */
const view = (
    summary: { first: IAgentActivityEntry; last: IAgentActivityEntry; pushes: number } | null | undefined,
    origin: IProjectOrigin | undefined
): IOriginView | undefined => {
    if (summary) {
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
    }
    if (origin && toolOf(origin.source)) {
        return {
            agent: agentLabel(origin.agent),
            tool: toolOf(origin.source)?.label,
            toolKey: origin.source,
            first: day(origin.pushed_at),
            judges: origin.judges?.model || undefined,
            reported: false,
        };
    }
    return undefined;
};

const describeOrigin = (v: IOriginView): string => {
    const who = [v.agent && `by ${v.agent}`, v.tool && `via ${v.tool}`].filter(Boolean).join(' ');
    const parts = [`Pushed ${who || 'by an AI agent'}${v.first ? ` on ${v.first}` : ''}.`];
    if (v.reported) parts.push('The agent and tool are as the client reported them.');
    if (v.channel) parts.push(`Written ${CHANNELS[v.channel]}, as this project's owner.`);
    if (v.judges) parts.push(`Judged by ${v.judges}.`);
    if (v.last) parts.push(`Last agent change ${v.last}.`);
    return parts.join(' ');
};

/**
 * Marks a project or meta-analysis an agent made or changed: the tool it declared ("Synthesizer"), else the agent
 * ("Claude Code"), else "Agent". The owner can open the history of its pushes. Renders nothing for
 * a project no agent wrote.
 */
const ProjectOriginChip = ({
    recordId,
    recordType = 'projects',
    origin,
    summary: givenSummary,
    showActivity = false,
    ...chipProps
}: {
    /** The Compose record: a project (the default) or a meta-analysis (recordType "meta-analyses"). */
    recordId?: string;
    recordType?: 'projects' | 'meta-analyses';
    origin?: IProjectOrigin;
    /** A list fetches every card's summary at once and passes it in; null means no agent wrote it. */
    summary?: IAgentActivitySummary | null;
    showActivity?: boolean;
} & ChipProps) => {
    const { data: fetched } = useAgentActivitySummary(recordType, recordId, givenSummary === undefined);
    const summary = givenSummary === undefined ? fetched : givenSummary;
    const [open, setOpen] = useState(false);
    const v = view(summary, origin);
    if (!v) return null;
    // The push history is the owner's, and is kept per project.
    const canOpen = showActivity && recordType === 'projects' && !!recordId;

    const tool = toolOf(v.toolKey);
    const { Icon, tint } = tool ?? GENERIC_AGENT;
    const label = tool?.label ?? v.agent ?? GENERIC_AGENT.label;

    return (
        <>
            <Tooltip title={describeOrigin(v)} placement="top">
                <Chip
                    label={label}
                    icon={<Icon />}
                    variant="outlined"
                    size="small"
                    onClick={canOpen ? () => setOpen(true) : undefined}
                    {...chipProps}
                    sx={{
                        // As the Hub draws its tiles: a light wash of the tint, text in the usual colour.
                        backgroundColor: `${tint}1f`,
                        borderColor: `${tint}70`,
                        '.MuiChip-icon': { color: tint },
                        ...chipProps.sx,
                    }}
                />
            </Tooltip>
            {canOpen && <AgentActivityDialog projectId={recordId} open={open} onClose={() => setOpen(false)} />}
        </>
    );
};

export default ProjectOriginChip;
