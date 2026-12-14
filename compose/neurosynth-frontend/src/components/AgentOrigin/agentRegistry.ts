import { AutoAwesome, SmartToy } from '@mui/icons-material';
import { SvgIconComponent } from '@mui/icons-material';
import { SYNTHESIZER_TINT } from 'components/Hub/Hub.consts';

/**
 * The agents and tools Compose knows by name. NeuroStore and Compose record what a client
 * declares in its Neurostore-Agent and Neurostore-Tool headers (ADR 0024); a name missing here
 * is still shown, as the client sent it, with the generic icon.
 *
 * Only our own tools get an icon and a tint. Agents are labels only, without their makers' logos.
 */
export interface IAgentTool {
    label: string;
    Icon: SvgIconComponent;
    tint: string;
}

export const AGENT_TOOLS: Record<string, IAgentTool> = {
    synthesizer: { label: 'Synthesizer', Icon: AutoAwesome, tint: SYNTHESIZER_TINT },
    'neurostore-mcp': { label: 'the Neurostore MCP server', Icon: SmartToy, tint: '#8ed6ff' },
};

export const AGENT_LABELS: Record<string, string> = {
    'claude-code': 'Claude Code',
    'claude-ai': 'Claude',
    codex: 'Codex',
    opencode: 'OpenCode',
    'gemini-cli': 'Gemini CLI',
    cursor: 'Cursor',
};

export const GENERIC_AGENT: IAgentTool = { label: 'Agent', Icon: SmartToy, tint: '#9e9e9e' };

/** `claude-code/2.1.4` or a bare name: the part before the slash. */
export const productName = (product?: string | null) => (product || '').split('/')[0].trim().toLowerCase();

export const toolOf = (name?: string | null): IAgentTool | undefined => {
    const key = productName(name);
    if (!key) return undefined;
    return AGENT_TOOLS[key] ?? { ...GENERIC_AGENT, label: key };
};

export const agentLabel = (name?: string | null): string | undefined => {
    const key = productName(name);
    if (!key) return undefined;
    return AGENT_LABELS[key] ?? key;
};
