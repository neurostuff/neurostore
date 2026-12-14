import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IAgentActivitySummary } from 'hooks/agentActivity/useAgentActivity';
import { Mock } from 'vitest';
import ProjectOriginChip from './ProjectOriginChip';

vi.mock('hooks/agentActivity/useAgentActivity', () => ({
    useAgentActivitySummary: vi.fn().mockReturnValue({ data: undefined }),
    useProjectAgentPushes: vi.fn().mockReturnValue({ data: [], isLoading: false, isError: false }),
}));

const summary = (first: Partial<IAgentActivitySummary['first']>, last = first): IAgentActivitySummary => ({
    record_type: 'projects',
    record_id: 'p1',
    writes: 2,
    pushes: 2,
    first: { at: '2026-12-14T10:00:00Z', channel: 'agent-app', agent: null, tool: null, push_id: 'a', ...first },
    last: { at: '2026-12-14T10:00:00Z', channel: 'agent-app', agent: null, tool: null, push_id: 'b', ...last },
});

const tooltip = async (label: string) => {
    await userEvent.hover(screen.getByText(label));
    return screen.findByRole('tooltip');
};

describe('ProjectOriginChip', () => {
    it('renders nothing for a project no agent wrote', () => {
        const { container } = render(<ProjectOriginChip recordId="p1" summary={null} />);

        expect(container).toBeEmptyDOMElement();
    });

    it('names the tool an agent pushed with, and what was reported and what verified', async () => {
        render(
            <ProjectOriginChip
                recordId="p1"
                summary={summary({
                    agent: { name: 'claude-code', version: '2.1.4' },
                    tool: { name: 'synthesizer', version: '0.4.0' },
                })}
            />
        );

        expect(await tooltip('Synthesizer')).toHaveTextContent(
            /Pushed by Claude Code via Synthesizer 0\.4\.0 on .*as the client reported them.*through the agent sign-in/
        );
    });

    it('names the agent when no tool was declared, as an MCP connector', async () => {
        render(
            <ProjectOriginChip recordId="p1" summary={summary({ agent: { name: 'codex' }, channel: 'on-behalf-of' })} />
        );

        expect(await tooltip('Codex')).toHaveTextContent('through a connector acting for its owner');
    });

    it('shows an unknown agent by the name it declared', () => {
        render(<ProjectOriginChip recordId="p1" summary={summary({ agent: { name: 'my-bot', version: '1' } })} />);

        expect(screen.getByText('my-bot')).toBeInTheDocument();
    });

    it('falls back to the origin Synthesizer wrote for a project pushed before the activity record', async () => {
        render(
            <ProjectOriginChip
                recordId="p1"
                summary={null}
                origin={{ source: 'synthesizer', judges: { harness: 'claude', model: 'claude-sonnet-5-5' } }}
            />
        );

        expect(await tooltip('Synthesizer')).toHaveTextContent('Judged by claude-sonnet-5-5.');
    });

    it('fetches its own summary when none is passed in', async () => {
        const { useAgentActivitySummary } = await import('hooks/agentActivity/useAgentActivity');
        (useAgentActivitySummary as Mock).mockReturnValue({ data: summary({ agent: { name: 'opencode' } }) });

        render(<ProjectOriginChip recordId="p1" />);

        expect(screen.getByText('OpenCode')).toBeInTheDocument();
        expect(useAgentActivitySummary).toHaveBeenCalledWith('projects', 'p1', true);
    });
});
