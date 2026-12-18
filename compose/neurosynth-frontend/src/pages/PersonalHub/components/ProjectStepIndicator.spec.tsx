import { render } from '@testing-library/react';
import { INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import useProjectActiveStep from 'hooks/projects/useProjectActiveStep';
import { vi } from 'vitest';
import ProjectStepIndicator from './ProjectStepIndicator';

vi.mock('hooks/projects/useProjectActiveStep', () => ({ default: vi.fn() }));

const returnActiveStep = (
    activeStep: number,
    metaAnalyses: object[],
    metaAnalysesWithResults: object[],
    curationSkipped = false
) => {
    vi.mocked(useProjectActiveStep).mockReturnValue({
        activeStep,
        curationSkipped,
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

    it('marks meta-analyses done when one has results, though the steps before it are not started', () => {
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

    it('says curation was skipped, not done, for a project that started from a studyset', () => {
        const ranMetaAnalysis = { id: 'm1', results: [{ id: 'r1' }] };
        returnActiveStep(3, [ranMetaAnalysis], [ranMetaAnalysis], true);

        const text = renderIndicator();

        expect(text).toContain('Curation (skipped)');
        expect(text).not.toContain('Curation, done');
        expect(text).toContain('Extraction, done');
        expect(text).toContain('Meta Analyses (1), done');
    });
});
