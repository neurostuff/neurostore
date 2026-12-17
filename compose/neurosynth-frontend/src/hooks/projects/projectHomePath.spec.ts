import { INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import { projectHomePath } from './projectHomePath';

const project = (provenance: object) => ({ id: 'p1', provenance }) as unknown as INeurosynthProjectReturn;

describe('projectHomePath', () => {
    it('opens a project pushed with its review on the Review tab', () => {
        expect(
            projectHomePath(
                project({ synthesizerReview: { schema: 1 }, metaAnalysisMetadata: { canEditMetaAnalyses: true } })
            )
        ).toBe('/projects/p1/review');
    });

    it('opens a project with meta-analyses on them, and any other on the project', () => {
        expect(projectHomePath(project({ metaAnalysisMetadata: { canEditMetaAnalyses: true } }))).toBe(
            '/projects/p1/meta-analyses'
        );
        expect(projectHomePath(project({}))).toBe('/projects/p1');
    });
});
