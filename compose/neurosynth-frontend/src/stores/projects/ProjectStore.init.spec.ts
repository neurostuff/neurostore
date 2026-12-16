import { describe, expect, it, vi } from 'vitest';
import { INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import { ProjectReturnTypeEnum } from 'neurosynth-compose-typescript-sdk';
import { useProjectStore } from 'stores/projects/ProjectStore';

vi.mock('api/api.config', () => ({
    default: { NeurosynthServices: { ProjectsService: { projectsIdGet: vi.fn(), projectsIdPut: vi.fn() } } },
}));
vi.mock('@sentry/react', () => ({ captureException: vi.fn() }));

const load = (project: object) => {
    useProjectStore.getState().clearProjectStore();
    useProjectStore.getState().initProjectStore(project as INeurosynthProjectReturn);
    return useProjectStore.getState();
};

describe('initProjectStore', () => {
    it('loads a project whose provenance is null with an empty provenance', () => {
        const state = load({ id: 'api-made', name: 'made through the API', provenance: null });

        expect(state.name).toBe('made through the API');
        expect(state.provenance.curationMetadata.columns).toEqual([]);
        expect(state.provenance.extractionMetadata.studysetId).toBeUndefined();
        expect(state.provenance.metaAnalysisMetadata.canEditMetaAnalyses).toBe(false);
    });

    it('takes the analysis type from the project when its provenance has none', () => {
        const state = load({ id: 'ibma', type: ProjectReturnTypeEnum.Ibma, provenance: null });

        expect(state.provenance.type).toBe('IBMA');
    });

    it('keeps the parts of a partial provenance and fills the rest', () => {
        const state = load({
            id: 'partial',
            provenance: { extractionMetadata: { studysetId: 'ss1', annotationId: 'an1' } },
        });

        expect(state.provenance.extractionMetadata).toEqual({
            studysetId: 'ss1',
            annotationId: 'an1',
            studyStatusList: [],
        });
        expect(state.provenance.curationMetadata.prismaConfig.isPrisma).toBe(false);
    });
});
