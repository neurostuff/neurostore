import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ProjectOriginChip from './ProjectOriginChip';

describe('ProjectOriginChip', () => {
    it('renders nothing for a project made in this app', () => {
        const { container } = render(<ProjectOriginChip />);

        expect(container).toBeEmptyDOMElement();
    });

    it('renders nothing for a source it does not know', () => {
        const { container } = render(<ProjectOriginChip origin={{ source: 'something-else' }} />);

        expect(container).toBeEmptyDOMElement();
    });

    it('labels a project pushed by Synthesizer and says who judged it', async () => {
        render(
            <ProjectOriginChip
                origin={{ source: 'synthesizer', judges: { harness: 'claude', model: 'claude-sonnet-5-5' } }}
            />
        );

        await userEvent.hover(screen.getByText('Synthesizer'));

        expect(await screen.findByRole('tooltip')).toHaveTextContent('Judged by claude-sonnet-5-5.');
    });

    it('leaves out what the origin does not say', async () => {
        render(<ProjectOriginChip origin={{ source: 'synthesizer', pushed_at: 'not a date' }} />);

        await userEvent.hover(screen.getByText('Synthesizer'));

        expect(await screen.findByRole('tooltip')).toHaveTextContent(
            /^Screened and extracted by an AI agent with Synthesizer, then pushed here\.$/
        );
    });
});
