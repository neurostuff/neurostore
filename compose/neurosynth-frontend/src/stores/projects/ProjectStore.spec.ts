import { INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import { act, renderHook } from '@testing-library/react';
import { ProjectReturnTypeEnum } from 'neurosynth-compose-typescript-sdk';
import {
    useInitProjectStore,
    useInitProjectStoreIfRequired,
    useProjectExtractionMetadata,
    useProjectMetaAnalyses,
    useProjectName,
    useUpdateExtractionMetadata,
    useUpdateProjectMetaAnalyses,
    useUpdateProjectName,
    useClearProjectStore,
    useProjectMetaAnalysisCanEdit,
    useProjectMetadataHasUnsavedchanges,
    useProjectProvenance,
    useUpdateProjectMetadata,
} from 'stores/projects/ProjectStore';
import useGetProjectById from 'hooks/projects/useGetProjectById';
import { Mock, vi } from 'vitest';

vi.mock('api/api.config', () => ({
    default: {
        NeurosynthServices: {
            ProjectsService: { projectsIdGet: vi.fn().mockResolvedValue({ data: {} }), projectsIdPut: vi.fn() },
        },
    },
}));

vi.mock('@auth0/auth0-react');
vi.mock('@tanstack/react-query');
vi.mock('notistack');
vi.mock('react-router-dom');
vi.mock('hooks/projects/useGetProjectById', () => ({ default: vi.fn() }));
vi.mock('hooks/projects/useUpdateProject', () => ({
    default: () => ({ mutate: updateProject, isPending: false, isError: false }),
}));

const updateProject = vi.hoisted(() => vi.fn());

const loadProject = (project: object) => {
    const { result } = renderHook(() => ({
        clear: useClearProjectStore(),
        init: useInitProjectStore(),
        updateMetadata: useUpdateProjectMetadata(),
        provenance: useProjectProvenance(),
        canEditMetaAnalyses: useProjectMetaAnalysisCanEdit(),
        hasUnsavedChanges: useProjectMetadataHasUnsavedchanges(),
    }));
    act(() => {
        result.current.clear();
        result.current.updateMetadata({ updateProject });
        result.current.init({ id: 'project-id', ...project } as INeurosynthProjectReturn);
    });
    return result;
};

describe('initProjectStore', () => {
    it('loads a project with null provenance as an empty project', () => {
        const { provenance } = loadProject({ provenance: null }).current;

        expect(provenance.type).toBe('CBMA');
        expect(provenance.curationMetadata.columns).toEqual([]);
        expect(provenance.curationMetadata.prismaConfig.isPrisma).toBe(false);
        expect(provenance.extractionMetadata.studyStatusList).toEqual([]);
        expect(provenance.metaAnalysisMetadata.canEditMetaAnalyses).toBe(false);
    });

    it('keeps an IBMA project as IBMA when its provenance has no type', () => {
        expect(loadProject({ type: ProjectReturnTypeEnum.Ibma, provenance: null }).current.provenance.type).toBe(
            'IBMA'
        );
        expect(loadProject({ type: ProjectReturnTypeEnum.Ibma, provenance: {} }).current.provenance.type).toBe('IBMA');
    });

    it('takes missing extraction ids from the project', () => {
        const { provenance } = loadProject({
            neurostore_studyset_id: 'project-studyset',
            neurostore_annotation_id: 'project-annotation',
            provenance: null,
        }).current;

        expect(provenance.extractionMetadata.studysetId).toBe('project-studyset');
        expect(provenance.extractionMetadata.annotationId).toBe('project-annotation');
    });

    it('does not save the project', async () => {
        vi.useFakeTimers();
        const result = loadProject({ provenance: null });
        await act(() => vi.runAllTimersAsync());
        vi.useRealTimers();

        expect(result.current.hasUnsavedChanges).toBe(false);
        expect(updateProject).not.toHaveBeenCalled();
    });
});

describe('useProjectMetaAnalysisCanEdit', () => {
    it('is true for a project with meta-analyses, without changing the project', () => {
        const result = loadProject({ meta_analyses: ['ma-1'], provenance: null });

        expect(result.current.canEditMetaAnalyses).toBe(true);
        expect(result.current.provenance.metaAnalysisMetadata.canEditMetaAnalyses).toBe(false);
    });

    it('follows the saved flag for a project without meta-analyses', () => {
        expect(loadProject({ meta_analyses: [], provenance: null }).current.canEditMetaAnalyses).toBe(false);
        expect(
            loadProject({
                meta_analyses: [],
                provenance: { metaAnalysisMetadata: { canEditMetaAnalyses: true } },
            }).current.canEditMetaAnalyses
        ).toBe(true);
    });
});

describe('useInitProjectStoreIfRequired', () => {
    let projectCount = 0;

    const openProject = (meta_analyses: string[]) => {
        const project = { id: `project-${++projectCount}`, name: 'my project', provenance: null };
        const serve = (ids: string[], linked: object = {}) =>
            (useGetProjectById as Mock).mockReturnValue({ data: { ...project, ...linked, meta_analyses: ids } });
        serve(meta_analyses);
        const { result, rerender } = renderHook(() => {
            useInitProjectStoreIfRequired(project.id);
            return {
                name: useProjectName(),
                metaAnalyses: useProjectMetaAnalyses(),
                extraction: useProjectExtractionMetadata(),
                updateExtraction: useUpdateExtractionMetadata(),
                hasUnsavedChanges: useProjectMetadataHasUnsavedchanges(),
                updateName: useUpdateProjectName(),
                updateMetaAnalyses: useUpdateProjectMetaAnalyses(),
            };
        });
        return {
            result,
            receive: (ids: string[], linked?: object) => {
                serve(ids, linked);
                rerender();
            },
        };
    };

    it('picks up meta-analyses added elsewhere to the open project, without saving', () => {
        const { result, receive } = openProject(['ma-1']);

        receive(['ma-1', 'ma-2']);

        expect(result.current.metaAnalyses).toEqual(['ma-1', 'ma-2']);
        expect(result.current.hasUnsavedChanges).toBe(false);
    });

    it('keeps unsaved edits to the open project', () => {
        vi.useFakeTimers();
        const { result, receive } = openProject([]);
        act(() => result.current.updateName('my new name'));

        receive(['ma-1']);

        expect(result.current.metaAnalyses).toEqual(['ma-1']);
        expect(result.current.name).toBe('my new name');
        expect(result.current.hasUnsavedChanges).toBe(true);
        vi.clearAllTimers();
        vi.useRealTimers();
    });

    it('keeps a meta-analysis that was just created when older data arrives', () => {
        const { result, receive } = openProject(['ma-1']);
        act(() => result.current.updateMetaAnalyses(['ma-1', 'just-created']));

        receive(['ma-1']);

        expect(result.current.metaAnalyses).toEqual(['ma-1', 'just-created']);
    });

    it('picks up a studyset and annotation linked elsewhere to the open project, without saving', () => {
        const { result, receive } = openProject([]);

        receive(['ma-1'], { neurostore_studyset_id: 'ss-1', neurostore_annotation_id: 'an-1' });

        expect(result.current.extraction).toEqual({ studysetId: 'ss-1', annotationId: 'an-1', studyStatusList: [] });
        expect(result.current.hasUnsavedChanges).toBe(false);
    });

    it('keeps the studyset and annotation the open project already has', () => {
        vi.useFakeTimers();
        const { result, receive } = openProject([]);
        act(() => result.current.updateExtraction({ studysetId: 'mine', annotationId: 'my-annotation' }));

        receive([], { neurostore_studyset_id: 'ss-1', neurostore_annotation_id: 'an-1' });

        expect(result.current.extraction.studysetId).toBe('mine');
        expect(result.current.extraction.annotationId).toBe('my-annotation');
        vi.clearAllTimers();
        vi.useRealTimers();
    });
});
