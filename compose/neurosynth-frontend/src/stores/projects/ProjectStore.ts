import { useAuth0 } from '@auth0/auth0-react';
import useGetProjectById from 'hooks/projects/useGetProjectById';
import { EAnalysisType, INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import { ISource, ITag } from 'pages/Curation/Curation.types';
import { useSnackbar } from 'notistack';
import {
    addNewStubsHelper,
    addOrUpdateStudyListStatusHelper,
    addTagToStubHelper,
    createNewExclusionHelper,
    demoteStubHelper,
    getExclusionsHelper,
    handleDragEndHelper,
    initCurationHelper,
    promoteAllUncategorizedHelper,
    promoteStubHelper,
    removeTagFromStubHelper,
    replaceStudyListStatusIdHelper,
    setExclusionForStubHelper,
    setGivenStudyStatusesAsCompleteHelper,
    updateExclusionTagHelper,
    updateStubFieldHelper,
    withDefaultProvenance,
} from 'stores/projects/ProjectStore.helpers';
import { useEffect, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import API from 'api/api.config';
import { create } from 'zustand';
import { ProjectReturnTypeEnum } from 'neurosynth-compose-typescript-sdk';
import { TProjectStore } from 'stores/projects/ProjectStore.types';
import { autosave } from 'stores/middleware/autosave';
import {
    disposeProjectSaveQueueIfIdle,
    getProjectSaveQueue,
    peekProjectSaveQueue,
} from 'stores/projects/ProjectStore.saveQueue';
import { SaveQueueSnapshot } from 'helpers/SaveQueue';

const SAVING_ACTIONS = [
    'initCuration',
    'updateProjectName',
    'updateProjectIsPublic',
    'updateProjectDescription',
    'allowEditMetaAnalyses',
    'handleDrag',
    'createNewExclusion',
    'createNewInfoTag',
    'addTagToStub',
    'createNewIdentificationSource',
    'addNewStubs',
    'updateExclusionTag',
    'updateStubField',
    'removeTagFromStub',
    'setExclusionForStub',
    'promoteStub',
    'demoteStub',
    'promoteAllUncategorized',
    'updateExtractionMetadata',
    'addOrUpdateStudyListStatus',
    'removeStudyListStatus',
    'replaceStudyListStatusId',
    'setGivenStudyStatusesAsComplete',
    'updateCurationColumns',
    'createNewCurationImport',
    'updateCurationImportName',
    'deleteCurationImport',
] as const;

export const useProjectStore = create<TProjectStore>()(
    autosave(
        (set, get) => {
    return {
        // project
        name: '',
        id: undefined,
        meta_analyses: [],
        description: '',
        neurostore_studyset_id: undefined,
        neurostore_annotation_id: undefined,
        created_at: undefined,
        updated_at: undefined,
        user: undefined,
        provenance: {
            type: EAnalysisType.CBMA,
            curationMetadata: {
                columns: [],
                prismaConfig: {
                    isPrisma: false,
                    identification: {
                        exclusionTags: [],
                    },
                    screening: {
                        exclusionTags: [],
                    },
                    eligibility: {
                        exclusionTags: [],
                    },
                },
                infoTags: [],
                exclusionTags: [],
                identificationSources: [],
                imports: [],
            },
            extractionMetadata: {
                studysetId: undefined,
                annotationId: undefined,
                studyStatusList: [],
            },
            metaAnalysisMetadata: {
                canEditMetaAnalyses: false,
            },
        },

        metadata: {
            enqueueSnackbar: undefined,
            logout: undefined,
            getProjectIsLoading: false,
            isError: false,
            error: undefined,
            queryClient: undefined,
        },

        // just for testing purposes
        clearProvenance: async () => {
            const emptyProvenance = {
                type: EAnalysisType.CBMA,
                curationMetadata: {
                    columns: [],
                    prismaConfig: {
                        isPrisma: false,
                        identification: {
                            exclusionTags: [],
                        },
                        screening: {
                            exclusionTags: [],
                        },
                        eligibility: {
                            exclusionTags: [],
                        },
                    },
                    infoTags: [],
                    exclusionTags: [],
                    identificationSources: [],
                    imports: [],
                },
                extractionMetadata: {
                    studysetId: undefined,
                    annotationId: undefined,
                    studyStatusList: [],
                },
                metaAnalysisMetadata: {
                    canEditMetaAnalyses: false,
                },
            };
            const id = useProjectStore.getState().id;

            const res = await API.NeurosynthServices.ProjectsService.projectsIdPut(id || '', true, {
                neurostore_studyset_id: undefined,
                neurostore_annotation_id: undefined,
                provenance: emptyProvenance,
            });
            set((state) => ({
                ...state,
                neurostore_studyset_id: undefined,
                neurostore_annotation_id: undefined,
                provenance: {
                    ...emptyProvenance,
                },
                updated_at: res.data.updated_at,
                created_at: res.data.created_at,
            }));
        },
        updateProjectMetaAnalyses: (meta_analyses: string[]) => {
            set((state) => ({
                ...state,
                meta_analyses: meta_analyses,
            }));
        },
        initProjectStore: async (project: INeurosynthProjectReturn | undefined) => {
            if (!project) return;

            if (project.id) getProjectSaveQueue(project.id, { get, set });

            set((state) => ({
                ...state,
                ...project,
                ...('provenance' in project
                    ? {
                          provenance: withDefaultProvenance(
                              project.provenance,
                              project.type === ProjectReturnTypeEnum.Ibma ? EAnalysisType.IBMA : EAnalysisType.CBMA
                          ),
                      }
                    : {}),
            }));
        },
        updateProjectMetadata: (metadataUpdate) => {
            set((state) => ({
                ...state,
                metadata: {
                    ...state.metadata,
                    ...metadataUpdate,
                },
            }));
        },
        clearProjectStore: () => {
            disposeProjectSaveQueueIfIdle(get().id);
            set(() => ({
                name: '',
                id: undefined,
                meta_analyses: [],
                description: '',
                neurostore_studyset_id: undefined,
                neurostore_annotation_id: undefined,
                user: undefined,
                updated_at: undefined,
                created_at: undefined,
                provenance: {
                    type: EAnalysisType.CBMA,
                    curationMetadata: {
                        columns: [],
                        prismaConfig: {
                            isPrisma: false,
                            identification: {
                                exclusionTags: [],
                            },
                            screening: {
                                exclusionTags: [],
                            },
                            eligibility: {
                                exclusionTags: [],
                            },
                        },
                        infoTags: [],
                        exclusionTags: [],
                        identificationSources: [],
                        imports: [],
                    },
                    extractionMetadata: {
                        studysetId: undefined,
                        annotationId: undefined,
                        studyStatusList: [],
                    },
                    metaAnalysisMetadata: {
                        canEditMetaAnalyses: false,
                    },
                },
                metadata: {
                    enqueueSnackbar: undefined,
                    logout: undefined,
                    getProjectIsLoading: false,
                    isError: false,
                    error: undefined,
                    queryClient: undefined,
                },
            }));
        },
        initCuration: (cols, isPrisma) => {
            set((state) => ({
                ...state,
                provenance: {
                    ...state.provenance,
                    curationMetadata: {
                        ...state.provenance.curationMetadata,
                        ...initCurationHelper(cols, isPrisma),
                    },
                },
            }));
        },
        updateProjectName: (name: string) => {
            set((state) => ({
                ...state,
                name: name,
            }));
        },
        updateProjectIsPublic: (isPublic: boolean) => {
            set((state) => ({
                ...state,
                public: isPublic,
            }));
        },
        updateProjectDescription: (description: string) => {
            set((state) => ({
                ...state,
                description: description,
            }));
        },
        allowEditMetaAnalyses: (allowed: boolean) => {
            set((state) => ({
                ...state,
                provenance: {
                    ...state.provenance,
                    metaAnalysisMetadata: {
                        ...state.provenance.metaAnalysisMetadata,
                        canEditMetaAnalyses: allowed,
                    },
                },
            }));
        },
        handleDrag: (result, provided) => {
            set((state) => ({
                ...state,
                provenance: {
                    ...state.provenance,
                    curationMetadata: {
                        ...state.provenance.curationMetadata,
                        columns: handleDragEndHelper(state.provenance.curationMetadata.columns, result, provided),
                    },
                },
            }));
        },
        createNewExclusion: (newExclusion, phase) => {
            set((state) => ({
                ...state,
                provenance: {
                    ...state.provenance,
                    curationMetadata: {
                        ...createNewExclusionHelper(state.provenance.curationMetadata, newExclusion, phase),
                    },
                },
            }));
        },
        createNewInfoTag: (newTag: ITag) => {
            set((state) => ({
                ...state,
                provenance: {
                    ...state.provenance,
                    curationMetadata: {
                        ...state.provenance.curationMetadata,
                        infoTags: [...state.provenance.curationMetadata.infoTags, { ...newTag }],
                    },
                },
            }));
        },
        addTagToStub: (columnIndex, stubId, newTag) => {
            set((state) => ({
                ...state,
                provenance: {
                    ...state.provenance,
                    curationMetadata: {
                        ...state.provenance.curationMetadata,
                        columns: addTagToStubHelper(
                            state.provenance.curationMetadata.columns,
                            columnIndex,
                            stubId,
                            newTag
                        ),
                    },
                },
            }));
        },
        createNewIdentificationSource: (newSource: ISource) => {
            set((state) => ({
                ...state,
                provenance: {
                    ...state.provenance,
                    curationMetadata: {
                        ...state.provenance.curationMetadata,
                        identificationSources: [
                            ...state.provenance.curationMetadata.identificationSources,
                            { ...newSource },
                        ],
                    },
                },
            }));
        },
        addNewStubs: (stubs) => {
            set((state) => ({
                ...state,
                provenance: {
                    ...state.provenance,
                    curationMetadata: {
                        ...state.provenance.curationMetadata,
                        columns: addNewStubsHelper(state.provenance.curationMetadata.columns, stubs),
                    },
                },
            }));
        },
        updateCurationColumns(columns) {
            set((state) => ({
                ...state,
                provenance: {
                    ...state.provenance,
                    curationMetadata: {
                        ...state.provenance.curationMetadata,
                        columns: columns,
                    },
                },
            }));
        },
        createNewCurationImport(newCurationImport) {
            set((state) => ({
                ...state,
                provenance: {
                    ...state.provenance,
                    curationMetadata: {
                        ...state.provenance.curationMetadata,
                        imports: [...(state.provenance.curationMetadata.imports || []), newCurationImport],
                    },
                },
            }));
        },
        updateCurationImportName(curationImportId, name) {
            set((state) => ({
                ...state,
                provenance: {
                    ...state.provenance,
                    curationMetadata: {
                        ...state.provenance.curationMetadata,
                        imports: (state.provenance.curationMetadata.imports || []).map((imp) =>
                            imp.id === curationImportId ? { ...imp, name } : imp
                        ),
                    },
                },
            }));
        },
        updateExclusionTag: (exclusionIdToUpdate, newName) => {
            set((state) => {
                return {
                    ...state,
                    provenance: updateExclusionTagHelper(state.provenance, exclusionIdToUpdate, newName),
                };
            });
        },
        deleteCurationImport(importId) {
            set((state) => ({
                ...state,
                provenance: {
                    ...state.provenance,
                    curationMetadata: {
                        ...state.provenance.curationMetadata,
                        columns: state.provenance.curationMetadata.columns.map((col) => {
                            return {
                                ...col,
                                stubStudies: col.stubStudies.filter((stub) => stub.importId !== importId),
                            };
                        }),
                        imports: state.provenance.curationMetadata.imports.filter((x) => x.id !== importId),
                    },
                },
            }));
        },
        updateStubField: (columnIndex, stubId, field, value) => {
            set((state) => ({
                ...state,
                provenance: {
                    ...state.provenance,
                    curationMetadata: {
                        ...state.provenance.curationMetadata,
                        columns: updateStubFieldHelper(
                            state.provenance.curationMetadata.columns,
                            columnIndex,
                            stubId,
                            field,
                            value
                        ),
                    },
                },
            }));
        },
        removeTagFromStub: (columnIndex, stubId, tagId) => {
            set((state) => ({
                ...state,
                provenance: {
                    ...state.provenance,
                    curationMetadata: {
                        ...state.provenance.curationMetadata,
                        columns: removeTagFromStubHelper(
                            state.provenance.curationMetadata.columns,
                            columnIndex,
                            stubId,
                            tagId
                        ),
                    },
                },
            }));
        },
        setExclusionForStub: (columnIndex, stubId, exclusionId) => {
            set((state) => ({
                ...state,
                provenance: {
                    ...state.provenance,
                    curationMetadata: {
                        ...state.provenance.curationMetadata,
                        columns: setExclusionForStubHelper(
                            state.provenance.curationMetadata.columns,
                            columnIndex,
                            stubId,
                            exclusionId
                        ),
                    },
                },
            }));
        },
        promoteStub: (columnIndex, stubId) => {
            set((state) => ({
                ...state,
                provenance: {
                    ...state.provenance,
                    curationMetadata: {
                        ...state.provenance.curationMetadata,
                        columns: promoteStubHelper(state.provenance.curationMetadata.columns, columnIndex, stubId),
                    },
                },
            }));
        },
        demoteStub: (columnIndex, stubId) => {
            set((state) => ({
                ...state,
                provenance: {
                    ...state.provenance,
                    curationMetadata: {
                        ...state.provenance.curationMetadata,
                        columns: demoteStubHelper(state.provenance.curationMetadata.columns, columnIndex, stubId),
                    },
                },
            }));
        },
        promoteAllUncategorized: () => {
            set((state) => ({
                ...state,
                provenance: {
                    ...state.provenance,
                    curationMetadata: {
                        ...state.provenance.curationMetadata,
                        columns: promoteAllUncategorizedHelper(state.provenance.curationMetadata.columns),
                    },
                },
            }));
        },
        updateExtractionMetadata: (metadata) => {
            set((state) => ({
                ...state,
                ...('studysetId' in metadata ? { neurostore_studyset_id: metadata.studysetId } : {}),
                ...('annotationId' in metadata ? { neurostore_annotation_id: metadata.annotationId } : {}),
                provenance: {
                    ...state.provenance,
                    extractionMetadata: {
                        ...state.provenance.extractionMetadata,
                        ...metadata,
                    },
                },
            }));
        },
        addOrUpdateStudyListStatus: (id, status) => {
            set((state) => ({
                ...state,
                provenance: {
                    ...state.provenance,
                    extractionMetadata: {
                        ...state.provenance.extractionMetadata,
                        studyStatusList: [
                            ...addOrUpdateStudyListStatusHelper(
                                state.provenance.extractionMetadata.studyStatusList,
                                id,
                                status
                            ),
                        ],
                    },
                },
            }));
        },
        removeStudyListStatus: (id) => {
            set((state) => ({
                ...state,
                provenance: {
                    ...state.provenance,
                    extractionMetadata: {
                        ...state.provenance.extractionMetadata,
                        studyStatusList: state.provenance.extractionMetadata.studyStatusList.filter((x) => x.id !== id),
                    },
                },
            }));
        },
        replaceStudyListStatusId: (idToFindAndReplace, replaceWithId) => {
            set((state) => ({
                ...state,
                provenance: {
                    ...state.provenance,
                    extractionMetadata: {
                        ...state.provenance.extractionMetadata,
                        studyStatusList: [
                            ...replaceStudyListStatusIdHelper(
                                state.provenance.extractionMetadata.studyStatusList,
                                idToFindAndReplace,
                                replaceWithId
                            ),
                        ],
                    },
                },
            }));
        },
        setGivenStudyStatusesAsComplete: (studyIdList: string[]) => {
            set((state) => ({
                ...state,
                provenance: {
                    ...state.provenance,
                    extractionMetadata: {
                        ...state.provenance.extractionMetadata,
                        studyStatusList: [...setGivenStudyStatusesAsCompleteHelper(studyIdList)],
                    },
                },
            }));
        },
    };
        },
        {
            actions: SAVING_ACTIONS,
            onSave: ({ get, set }) => {
                const projectId = get().id;
                if (!projectId) return;
                getProjectSaveQueue(projectId, { get, set }).enqueue('save');
            },
        }
    )
);

// project metadata retrieval hooks
const IDLE_SNAPSHOT: SaveQueueSnapshot = { status: 'idle', pendingCount: 0, error: undefined };
const noopUnsubscribe = () => undefined;
const noopSubscribe = () => noopUnsubscribe;

export const useProjectSaveQueueSnapshot = (): SaveQueueSnapshot => {
    const projectId = useProjectStore((state) => state.id);
    const queue = peekProjectSaveQueue(projectId);
    return useSyncExternalStore(queue ? queue.subscribe : noopSubscribe, queue ? queue.getSnapshot : () => IDLE_SNAPSHOT);
};

export const useProjectMetadataHasUnsavedchanges = () => useProjectSaveQueueSnapshot().status !== 'idle';

// higher level project retrieval hooks
export const useProjectAnalysisType = () => useProjectStore((state) => state.provenance.type);
export const useProjectIsPublic = () => useProjectStore((state) => state.public);
export const useProjectCreatedAt = () =>
    useProjectStore((state) => (state.created_at ? new Date(state.created_at || '') : undefined));
export const useProjectUpdatedAt = () =>
    useProjectStore((state) => (state.updated_at ? new Date(state.updated_at || '') : undefined));
export const useProjectName = () => useProjectStore((state) => state.name);
export const useProjectType = () => useProjectStore((state) => state.type);
export const useProjectDescription = () => useProjectStore((state) => state.description);
export const useProjectProvenance = () => useProjectStore((state) => state.provenance);
export const useGetProjectIsLoading = () => useProjectStore((state) => state.metadata.getProjectIsLoading);
export const useUpdateProjectIsLoading = () => {
    const { status } = useProjectSaveQueueSnapshot();
    return status === 'flushing' || status === 'retrying';
};
export const useProjectIsError = () => {
    const { status } = useProjectSaveQueueSnapshot();
    const loadFailed = useProjectStore((state) => state.metadata.isError);
    return loadFailed || status === 'failed' || status === 'conflict';
};
export const useProjectUser = () => useProjectStore((state) => state.user);
export const useProjectUsername = () => useProjectStore((state) => state.username);
export const useProjectMetaAnalyses = () => useProjectStore((state) => state.meta_analyses);

// curation retrieval hooks
export const useProjectCurationColumns = () => useProjectStore((state) => state.provenance.curationMetadata.columns);
export const useProjectExclusionTags = () =>
    useProjectStore((state) => {
        return getExclusionsHelper(state.provenance);
    });
export const useProjectExclusionTag = (exclusionTagId: string | null) => {
    const exclusionTags = useProjectExclusionTags();
    if (exclusionTagId === null) return null;
    return exclusionTags.find((tag) => tag.id === exclusionTagId);
};
export const useProjectCurationIsLastColumn = (columnIndex: number) =>
    useProjectStore((state) => state.provenance.curationMetadata.columns.length <= columnIndex + 1);
export const useProjectNumCurationColumns = () =>
    useProjectStore((state) => state.provenance.curationMetadata.columns.length);
export const useProjectCurationColumn = (columnIndex: number) =>
    useProjectStore((state) => state.provenance.curationMetadata.columns[columnIndex]);
export const useProjectCurationSources = () =>
    useProjectStore((state) => state.provenance.curationMetadata.identificationSources);
export const useProjectExtractionMetadata = () => useProjectStore((state) => state.provenance.extractionMetadata);
export const useProjectId = () => useProjectStore((state) => state.id);
export const useProjectCurationIsPrisma = () =>
    useProjectStore((state) => state.provenance.curationMetadata.prismaConfig.isPrisma);
export const useProjectCurationPrismaConfig = () =>
    useProjectStore((state) => state.provenance.curationMetadata.prismaConfig);
export const useProjectCurationInfoTags = () => useProjectStore((state) => state.provenance.curationMetadata.infoTags);
export const useProjectCurationExclusionTags = () =>
    useProjectStore((state) => state.provenance.curationMetadata.exclusionTags);
export const useProjectCurationImports = () =>
    useProjectStore((state) => state.provenance.curationMetadata.imports || []);
export const useProjectCurationImport = (importId: string) =>
    useProjectStore((state) =>
        state.provenance.curationMetadata.imports.find((curationImport) => curationImport.id === importId)
    );
export const useProjectGetColumnForStub = (stubId: string) =>
    useProjectStore((state) => {
        const colIndex = state.provenance.curationMetadata.columns.findIndex((col) =>
            col.stubStudies.find((stub) => stub.id === stubId)
        );

        if (colIndex < 0) {
            return {
                column: undefined,
                columnIndex: -1,
            };
        }

        return {
            columnIndex: colIndex,
            column: state.provenance.curationMetadata.columns[colIndex],
        };
    });

export const useProjectCurationDuplicates = () =>
    useProjectStore((state) => {
        if (!state.provenance.curationMetadata.prismaConfig.isPrisma) return [];
        return state.provenance.curationMetadata.columns[0].stubStudies.filter((x) => x.exclusionTag !== null);
    });

// curation updater hooks
export const useUpdateProjectIsPublic = () => useProjectStore((state) => state.updateProjectIsPublic);
export const useUpdateProjectName = () => useProjectStore((state) => state.updateProjectName);
export const useUpdateProjectDescription = () => useProjectStore((state) => state.updateProjectDescription);
export const useInitProjectStore = () => useProjectStore((state) => state.initProjectStore);
export const useClearProjectStore = () => useProjectStore((state) => state.clearProjectStore);
export const useClearProvenance = () => useProjectStore((state) => state.clearProvenance);
export const useHandleCurationDrag = () => useProjectStore((state) => state.handleDrag);
export const useCreateNewCurationInfoTag = () => useProjectStore((state) => state.createNewInfoTag);
export const useUpdateCurationColumns = () => useProjectStore((state) => state.updateCurationColumns);
export const useCreateNewCurationImport = () => useProjectStore((state) => state.createNewCurationImport);
export const useUpdateCurationImportName = () => useProjectStore((state) => state.updateCurationImportName);
export const useDeleteCurationImport = () => useProjectStore((state) => state.deleteCurationImport);
export const useAddNewCurationStubs = () => useProjectStore((state) => state.addNewStubs);
export const useUpdateStubField = () => useProjectStore((state) => state.updateStubField);
export const usePromoteStub = () => useProjectStore((state) => state.promoteStub);
export const useDemoteStub = () => useProjectStore((state) => state.demoteStub);
export const usePromoteAllUncategorized = () => useProjectStore((state) => state.promoteAllUncategorized);
export const useCreateCurationSource = () => useProjectStore((state) => state.createNewIdentificationSource);
export const useAddTagToStub = () => useProjectStore((state) => state.addTagToStub);
export const useRemoveTagFromStub = () => useProjectStore((state) => state.removeTagFromStub);
export const useSetExclusionForStub = () => useProjectStore((state) => state.setExclusionForStub);
export const useCreateNewExclusion = () => useProjectStore((state) => state.createNewExclusion);
export const useUpdateProjectMetadata = () => useProjectStore((state) => state.updateProjectMetadata);
export const useInitCuration = () => useProjectStore((state) => state.initCuration);
export const useUpdateExclusionTag = () => useProjectStore((state) => state.updateExclusionTag);

export const useInitProjectStoreIfRequired = (projectIdOverride?: string) => {
    const clearProjectStore = useClearProjectStore();
    const initProjectStore = useInitProjectStore();
    const updateProjectMetadata = useUpdateProjectMetadata();
    const projectIdFromProject = useProjectId();

    const { enqueueSnackbar } = useSnackbar();

    const { logout } = useAuth0();

    const { projectId: projectIdFromParams } = useParams<{ projectId: string; studyId: string }>();
    const projectId = projectIdOverride || projectIdFromParams;
    const queryClient = useQueryClient();

    const { data, isLoading: getProjectIsLoading, isError: getProjectIsError } = useGetProjectById(projectId);


    useEffect(() => {
        if (projectId && projectId !== projectIdFromProject && data) {
            clearProjectStore();
            initProjectStore(data);
            updateProjectMetadata({
                logout: logout,
                enqueueSnackbar: enqueueSnackbar,
                getProjectIsLoading: getProjectIsLoading,
                isError: getProjectIsError,
                queryClient: queryClient,
            });
        } else {
            updateProjectMetadata({
                getProjectIsLoading: getProjectIsLoading,
                isError: getProjectIsError,
                queryClient: queryClient,
            });
        }
    }, [
        clearProjectStore,
        enqueueSnackbar,
        initProjectStore,
        logout,
        updateProjectMetadata,
        data,
        getProjectIsLoading,
        getProjectIsError,
        projectId,
        projectIdFromProject,
        queryClient,
    ]);
};

// extraction updater hooks
export const useUpdateExtractionMetadata = () => useProjectStore((state) => state.updateExtractionMetadata);
export const useRemoveStudyListStatus = () => useProjectStore((state) => state.removeStudyListStatus);
export const useProjectExtractionAddOrUpdateStudyListStatus = () =>
    useProjectStore((state) => state.addOrUpdateStudyListStatus);
export const useProjectExtractionReplaceStudyListStatusId = () =>
    useProjectStore((state) => state.replaceStudyListStatusId);
export const useProjectExtractionSetGivenStudyStatusesAsComplete = () =>
    useProjectStore((state) => state.setGivenStudyStatusesAsComplete);

// extraction retrieval hooks
export const useProjectExtractionStudysetId = () =>
    useProjectStore((state) => state.provenance.extractionMetadata.studysetId);
export const useProjectExtractionAnnotationId = () =>
    useProjectStore((state) => state.provenance.extractionMetadata.annotationId);
export const useProjectExtractionStudyStatusList = () =>
    useProjectStore((state) => state.provenance.extractionMetadata.studyStatusList);
export const useProjectExtractionStudyStatus = (studyId: string) =>
    useProjectStore((state) => state.provenance.extractionMetadata.studyStatusList.find((x) => x.id === studyId));

// metaAnalysisAlgorithm updater hooks
export const useAllowEditMetaAnalyses = () => useProjectStore((state) => state.allowEditMetaAnalyses);
export const useUpdateProjectMetaAnalyses = () => useProjectStore((state) => state.updateProjectMetaAnalyses);

// metaAnalysisAlgorithm retrieval hooks
export const useProjectMetaAnalysisCanEdit = () =>
    useProjectStore((state) => state?.provenance?.metaAnalysisMetadata?.canEditMetaAnalyses);
