import { agentLabel, productName, toolOf } from './agentRegistry';

describe('agentRegistry', () => {
    it('reads the name off a declared product', () => {
        expect(productName('Claude-Code/2.1.4')).toBe('claude-code');
        expect(productName(undefined)).toBe('');
    });

    it('labels known agents and keeps unknown ones as declared', () => {
        expect(agentLabel('claude-code/2.1.4')).toBe('Claude Code');
        expect(agentLabel('my-bot')).toBe('my-bot');
        expect(agentLabel(null)).toBeUndefined();
    });

    it('gives our tools their icon and tint, and others the generic one', () => {
        expect(toolOf('synthesizer')?.label).toBe('Synthesizer');
        expect(toolOf('synthesizer')?.tint).toBe('#ff9fb8');
        expect(toolOf('other-tool')?.label).toBe('other-tool');
        expect(toolOf('')).toBeUndefined();
    });
});
