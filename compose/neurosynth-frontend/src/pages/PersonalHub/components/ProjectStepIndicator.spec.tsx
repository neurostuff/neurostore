import { render } from '@testing-library/react';
import { INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import useProjectActiveStep from 'hooks/projects/useProjectActiveStep';
import { vi } from 'vitest';
import ProjectStepIndicator from './ProjectStepIndicator';

vi.mock('hooks/projects/useProjectActiveStep', () => ({ default: vi.fn() }));

const returnActiveStep = (activeStep: number, metaAnalyses: object[], metaAnalysesWithResults: object[]) => {
    vi.mocked(useProjectActiveStep).mockReturnValue({
        activeStep,
        metaAnalyses,
        metaAnalysesWithResults,
    } as unknown as ReturnType<typeof useProjectActiveStep>);
};

const renderIndicator = () =>
    render(<ProjectStepIndicator project={{ id: 'p1' } as INeurosynthProjectReturn} />).container.textContent;

describe('ProjectStepIndicator', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('marks the steps before the current one done', () => {
        returnActiveStep(1, [], []);

        const text = renderIndicator();

        expect(text).toContain('Curation, done');
        expect(text).toContain('Extraction, current step');
        expect(text).toContain('Meta Analyses, not started');
    });

    it('marks meta-analyses done when one has results, though the project skipped curation and extraction', () => {
        const ranMetaAnalysis = { id: 'm1', results: [{ id: 'r1' }] };
        returnActiveStep(-1, [ranMetaAnalysis], [ranMetaAnalysis]);

        const text = renderIndicator();

        expect(text).toContain('Curation, not started');
        expect(text).toContain('Extraction, not started');
        expect(text).toContain('Meta Analyses (1), done');
    });

    it('leaves meta-analyses not started while none has results', () => {
        returnActiveStep(-1, [{ id: 'm1', results: [] }], []);

        expect(renderIndicator()).toContain('Meta Analyses (1), not started');
    });
});
