import { AutoAwesome, SmartToy } from '@mui/icons-material';
import { SvgIconComponent } from '@mui/icons-material';
import { SYNTHESIZER_TINT } from 'components/Hub/Hub.consts';

export interface IAgentTool {
    label: string;
    Icon: SvgIconComponent;
    tint: string;
}

export const AGENT_TOOLS: Record<string, IAgentTool> = {
    synthesizer: { label: 'Synthesizer', Icon: AutoAwesome, tint: SYNTHESIZER_TINT },
    'neurostore-mcp': { label: 'NeuroStore MCP server', Icon: SmartToy, tint: '#8ed6ff' },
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
