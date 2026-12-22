import { render, screen } from '@testing-library/react';
import ComingSoonChip from './ComingSoonChip';

describe('ComingSoonChip', () => {
    it('reads "Coming soon"', () => {
        render(<ComingSoonChip tone="light" />);

        expect(screen.getByText('Coming soon')).toBeInTheDocument();
    });

    it('uses a muted grey tag on light backgrounds', () => {
        render(<ComingSoonChip tone="light" />);

        expect(screen.getByText('Coming soon').parentElement).toHaveStyle({
            backgroundColor: 'rgba(0,0,0,0.06)',
            height: '18px',
        });
    });

    it('uses a translucent white tag on dark backgrounds', () => {
        render(<ComingSoonChip tone="dark" />);

        expect(screen.getByText('Coming soon').parentElement).toHaveStyle({
            backgroundColor: 'rgba(255,255,255,0.2)',
            color: 'rgba(255,255,255,0.88)',
            height: '18px',
        });
    });
});
