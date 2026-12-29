import { useAuth0 } from '@auth0/auth0-react';
import useGetProjectById from 'hooks/projects/useGetProjectById';
import { EAnalysisType, INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import { ICurationColumn, ICurationStubStudy, ISource, ITag } from 'pages/Curation/Curation.types';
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
} from 'stores/projects/ProjectStore.helpers';
import { useEffect, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import API from 'api/api.config';
import { create } from 'zustand';
import { TProjectStore } from 'stores/projects/ProjectStore.types';
import { TSaveOp } from 'stores/projects/ProjectStore.saveOps';
import {
    disposeProjectSaveQueueIfIdle,
    getProjectSaveQueue,
    peekProjectSaveQueue,
} from 'stores/projects/ProjectStore.saveQueue';
import { SaveQueueSnapshot } from 'helpers/SaveQueue';

export const useProjectStore = create<TProjectStore>()((set, get) => {
    const save = (...ops: TSaveOp[]) => {
        const projectId = get().id;
        if (!projectId) return;
        const queue = getProjectSaveQueue(projectId, { get, set });
        ops.forEach((op) => queue.enqueue(op));
    };
    const saveSettings = () => save({ kind: 'settings' });

    const columnsInStore = () => get().provenance.curationMetadata.columns;
    const setColumns = (columns: ICurationColumn[]) =>
        set((state) => ({
            ...state,
            provenance: {
                ...state.provenance,
                curationMetadata: { ...state.provenance.curationMetadata, columns },
            },
        }));

    const saveStubFields = (
        before: ICurationColumn[],
        after: ICurationColumn[],
        columnIndex: number,
        stubId: string,
        fields: (keyof ICurationStubStudy)[]
    ) => {
        if (after === before) return;
        setColumns(after);
        const stub = after[columnIndex].stubStudies.find((x) => x.id === stubId);
        if (!stub) return;
        save({ kind: 'update', id: stubId, fields: Object.fromEntries(fields.map((field) => [field, stub[field]])) });
    };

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

            const res = await API.NeurosynthServices.ProjectsService.projectsIdPut(id || '', true, undefined, {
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
            saveSettings();
        },
        updateProjectName: (name: string) => {
            set((state) => ({
                ...state,
                name: name,
            }));
            saveSettings();
        },
        updateProjectIsPublic: (isPublic: boolean) => {
            set((state) => ({
                ...state,
                public: isPublic,
            }));
            saveSettings();
        },
        updateProjectDescription: (description: string) => {
            set((state) => ({
                ...state,
                description: description,
            }));
            saveSettings();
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
            saveSettings();
        },
        handleDrag: (result, provided) => {
            const before = columnsInStore();
            const after = handleDragEndHelper(before, result, provided);
            const { source, destination } = result;
            if (after === before || !destination) return;
            const stubId = before.find((col) => col.id === source.droppableId)?.stubStudies[source.index]?.id;
            setColumns(after);
            if (stubId) save({ kind: 'move', id: stubId, columnId: destination.droppableId, index: destination.index });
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
            saveSettings();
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
            saveSettings();
        },
        addTagToStub: (columnIndex, stubId, newTag) => {
            const before = columnsInStore();
            const after = addTagToStubHelper(before, columnIndex, stubId, newTag);
            saveStubFields(before, after, columnIndex, stubId, ['tags']);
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
            saveSettings();
        },
        addNewStubs: (stubs) => {
            const before = columnsInStore();
            setColumns(addNewStubsHelper(before, stubs));
            save(...stubs.map((stub, index): TSaveOp => ({ kind: 'add', stub, columnId: before[0].id, index })));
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
            saveSettings();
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
            saveSettings();
        },
        updateExclusionTag: (exclusionIdToUpdate, newName) => {
            set((state) => {
                return {
                    ...state,
                    provenance: updateExclusionTagHelper(state.provenance, exclusionIdToUpdate, newName),
                };
            });
            saveSettings();
        },
        deleteCurationImport(importId) {
            const removed = columnsInStore().flatMap((col) =>
                col.stubStudies.filter((stub) => stub.importId === importId)
            );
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
            save(...removed.map((stub): TSaveOp => ({ kind: 'remove', id: stub.id })), { kind: 'settings' });
        },
        updateStubField: (columnIndex, stubId, field, value) => {
            const before = columnsInStore();
            const after = updateStubFieldHelper(before, columnIndex, stubId, field, value);
            saveStubFields(before, after, columnIndex, stubId, [field]);
        },
        removeTagFromStub: (columnIndex, stubId, tagId) => {
            const before = columnsInStore();
            const after = removeTagFromStubHelper(before, columnIndex, stubId, tagId);
            saveStubFields(before, after, columnIndex, stubId, ['tags']);
        },
        setExclusionForStub: (columnIndex, stubId, exclusionId) => {
            const before = columnsInStore();
            const after = setExclusionForStubHelper(before, columnIndex, stubId, exclusionId);
            saveStubFields(before, after, columnIndex, stubId, ['exclusionTag']);
        },
        promoteStub: (columnIndex, stubId) => {
            const before = columnsInStore();
            const after = promoteStubHelper(before, columnIndex, stubId);
            if (after === before) return;
            setColumns(after);
            save({ kind: 'move', id: stubId, columnId: before[columnIndex + 1].id, index: 0 });
        },
        demoteStub: (columnIndex, stubId) => {
            const before = columnsInStore();
            const after = demoteStubHelper(before, columnIndex, stubId);
            if (after === before) return;
            setColumns(after);
            save({ kind: 'move', id: stubId, columnId: before[columnIndex - 1].id, index: 0 });
        },
        promoteAllUncategorized: () => {
            const before = columnsInStore();
            const after = promoteAllUncategorizedHelper(before);
            if (after === before) return;
            setColumns(after);
            const [first, second] = before;
            const promoted = first.stubStudies.filter((stub) => stub.exclusionTag === null);
            save(
                ...promoted.map((stub, index): TSaveOp => ({
                    kind: 'move',
                    id: stub.id,
                    columnId: second.id,
                    index: second.stubStudies.length + index,
                }))
            );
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
            saveSettings();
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
            saveSettings();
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
            saveSettings();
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
            saveSettings();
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
            saveSettings();
        },
    };
});

// project metadata retrieval hooks
const IDLE_SNAPSHOT: SaveQueueSnapshot = { status: 'idle', pendingCount: 0, error: undefined };
const noopUnsubscribe = () => undefined;
const noopSubscribe = () => noopUnsubscribe;

export const useProjectSaveQueueSnapshot = (): SaveQueueSnapshot => {
    const projectId = useProjectStore((state) => state.id);
    const queue = peekProjectSaveQueue(projectId);
    return useSyncExternalStore(
        queue ? queue.subscribe : noopSubscribe,
        queue ? queue.getSnapshot : () => IDLE_SNAPSHOT
    );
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
