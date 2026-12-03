import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { StepCard } from './StepCard';

test('the subtitle can be a React element, so it can break lines', () => {
    const { container } = render(
        <StepCard
            title="Check each map"
            subtitle={
                <>
                    First sentence.
                    <br />
                    Second sentence.
                </>
            }
        >
            body
        </StepCard>,
    );
    expect(screen.getByText(/First sentence\./)).toBeInTheDocument();
    expect(screen.getByText(/Second sentence\./)).toBeInTheDocument();
    expect(container.querySelector('br')).not.toBeNull();
});
