import { vi, Mock } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useQueryClient } from '@tanstack/react-query';
import { EPropertyType } from 'components/EditMetadata/EditMetadata.types';
import {
    useCreateStudy,
    useUpdateAnnotationByAnnotationAndAnalysisIds,
    useUpdateAnnotationById,
    useUpdateStudyset,
} from 'hooks';
import { useSnackbar } from 'notistack';
import {
    PointsTableHandle,
    StudyAnnotationEdits,
    StudyAnnotationsTableHandle,
} from 'pages/StudyCBMA/context/StudyCBMAContext';
import { useNavigate } from 'react-router-dom';
import {
    useStudy,
    useStudyAnalyses,
    useStudyHasBeenEdited,
    useStudyUser,
    useStudyStore,
    useUpdateStudyInDB,
} from 'stores/study/StudyStore';
import { IStoreAnalysis } from 'stores/study/StudyStore.helpers';
import { mockAnalyses, mockStorePoints, mockStoreStudy, mockStudysetNotNested } from 'testing/mockData';
import API from 'api/api.config';
import useSaveStudy from './useSaveStudy';

vi.mock('@tanstack/react-query');
vi.mock('@auth0/auth0-react');
vi.mock('notistack');
vi.mock('react-router-dom');
vi.mock('stores/projects/ProjectStore');
vi.mock('stores/study/StudyStore');
vi.mock('hooks');
vi.mock('api/api.config');

const setAnnotationHasEdits = vi.fn();
const bumpPointsTableSeed = vi.fn();

// Using a dummy component in order to test a custom hook
const DummyComponent = (props: {
    studyAnnotationsTable?: StudyAnnotationsTableHandle;
    pointsTable?: PointsTableHandle;
    annotationHasEdits?: boolean;
}) => {
    const { isLoading, hasEdits, handleSave } = useSaveStudy(
        { current: props.studyAnnotationsTable ?? null },
        { current: props.pointsTable ?? null },
        props.annotationHasEdits ?? false,
        setAnnotationHasEdits,
        bumpPointsTableSeed
    );
    return (
        <div>
            <div data-testid="save-study-is-loading">{isLoading}</div>
            <div data-testid="save-study-has-edits">{hasEdits}</div>
            <button data-testid="save-study-button" onClick={handleSave}></button>
        </div>
    );
};

const createStudyAnnotationsTable = (annotationEdits?: StudyAnnotationEdits): StudyAnnotationsTableHandle => ({
    getAnnotationEdits: vi.fn().mockReturnValue(annotationEdits),
    markSaved: vi.fn(),
    insertAnalysisRow: vi.fn(),
    removeAnalysisRow: vi.fn(),
    updateAnalysisDetails: vi.fn(),
});

const createAnnotationEdits = (annotationEditsOverride?: Partial<StudyAnnotationEdits>): StudyAnnotationEdits => ({
    noteKeys: [{ key: 'included', type: EPropertyType.BOOLEAN, order: 0, default: true }],
    rows: [
        { analysis: 'analysis-1', study: 'study-id', isNew: false, note: { included: true } },
        { analysis: 'analysis-2', study: 'study-id', isNew: false, note: { included: false } },
    ],
    editedRowIndexes: new Set([1]),
    noteKeysHaveChanged: false,
    ...annotationEditsOverride,
});

// the saved study returns every analysis that was sent, in the order it was sent
const savedStudyOfSentAnalyses = () => ({
    analyses: (useStudyStore.getState().study.analyses as IStoreAnalysis[]).map((analysis, index) => ({
        id: analysis.id,
        order: index + 1,
    })),
});

const clickSave = async () => {
    await act(async () => {
        await userEvent.click(screen.getByTestId('save-study-button'));
    });
};

describe('useSaveStudy hook', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        const mockAnalysesWithXYZ = mockAnalyses();
        mockAnalysesWithXYZ[0].points = mockStorePoints();
        (useStudyAnalyses as Mock).mockReturnValue(mockAnalysesWithXYZ);
        (useStudyHasBeenEdited as Mock).mockReturnValue(false);
        (useStudyUser as Mock).mockReturnValue('some-github-user');
        (useUpdateStudyInDB as Mock).mockReturnValue(
            vi.fn().mockImplementation(async () => savedStudyOfSentAnalyses())
        );
    });

    it('should render', async () => {
        render(<DummyComponent />);
    });

    it('should save a new analysis that shares a name with another, matching it by order', async () => {
        const analyses = mockAnalyses();
        analyses[0].points = mockStorePoints();
        const sent = [...analyses, { ...analyses[0], id: 'temporary-id', isNew: true }];
        (useStudyAnalyses as Mock).mockReturnValue(sent);
        (useStudyHasBeenEdited as Mock).mockReturnValue(true);
        (useUpdateStudyInDB as Mock).mockReturnValue(
            vi.fn().mockResolvedValue({
                analyses: [
                    ...analyses.map((analysis, index) => ({ ...analysis, order: index + 1 })),
                    { id: 'saved-id', name: analyses[0].name, order: sent.length },
                ],
            })
        );
        const studyAnnotationsTable = createStudyAnnotationsTable(
            createAnnotationEdits({
                rows: [{ analysis: 'temporary-id', study: 'study-id', isNew: true, note: { included: false } }],
                editedRowIndexes: new Set([0]),
            })
        );

        render(<DummyComponent studyAnnotationsTable={studyAnnotationsTable} annotationHasEdits />);
        await clickSave();

        expect(useUpdateAnnotationByAnnotationAndAnalysisIds('').mutateAsync).toHaveBeenCalledWith([
            { id: 'annotation-id_saved-id', note: { included: false } },
        ]);
    });

    it('should save an edited study of the user whose existing analyses share a name', async () => {
        const analyses = mockAnalyses();
        analyses[0].points = mockStorePoints();
        (useStudyAnalyses as Mock).mockReturnValue([...analyses, { ...analyses[0], id: 'another-id' }]);
        (useStudyHasBeenEdited as Mock).mockReturnValue(true);

        render(<DummyComponent studyAnnotationsTable={createStudyAnnotationsTable()} />);
        await clickSave();

        expect(useUpdateStudyInDB()).toHaveBeenCalled();
    });

    it("should save an annotation change on someone else's study whose analyses share a name", async () => {
        const analyses = mockAnalyses();
        (useStudyAnalyses as Mock).mockReturnValue([...analyses, { ...analyses[0], id: 'another-id' }]);
        (useStudyUser as Mock).mockReturnValue('different-user');

        render(<DummyComponent studyAnnotationsTable={createStudyAnnotationsTable(createAnnotationEdits())} />);
        await clickSave();

        expect(useSnackbar().enqueueSnackbar).not.toHaveBeenCalledWith(expect.anything(), { variant: 'warning' });
        expect(useUpdateAnnotationByAnnotationAndAnalysisIds('').mutateAsync).toHaveBeenCalled();
        expect(useCreateStudy().mutateAsync).not.toHaveBeenCalled();
    });

    it('should save an annotation change on a study whose untouched points are incomplete', async () => {
        const analyses = mockAnalyses();
        analyses[0].points = [{ x: 10, y: undefined, z: undefined }];
        (useStudyAnalyses as Mock).mockReturnValue(analyses);

        render(<DummyComponent studyAnnotationsTable={createStudyAnnotationsTable(createAnnotationEdits())} />);
        await clickSave();

        expect(useUpdateAnnotationByAnnotationAndAnalysisIds('').mutateAsync).toHaveBeenCalled();
    });

    it('should move each annotation change onto the analysis copied from it when analyses share a name', async () => {
        const nonNestedMockStudyset = mockStudysetNotNested();
        const study = mockStoreStudy();
        study.id = (nonNestedMockStudyset.studies as string[])[0];
        (useStudy as Mock).mockReturnValue(study);
        (useStudyHasBeenEdited as Mock).mockReturnValue(true);
        (useStudyUser as Mock).mockReturnValue('different-user');
        const first = { ...mockAnalyses()[0], id: 'original-a', name: 'Greater reduction', points: mockStorePoints() };
        const second = { ...first, id: 'original-b' };
        (useStudyAnalyses as Mock).mockReturnValue([first, second]);
        (API.NeurostoreServices.StudiesService.studiesIdGet as Mock).mockResolvedValueOnce({
            data: {
                id: 'cloned-study-id',
                analyses: [
                    { id: 'copy-b', name: 'Greater reduction', source_id: 'original-b', order: 2 },
                    { id: 'copy-a', name: 'Greater reduction', source_id: 'original-a', order: 1 },
                ],
            },
        });
        const studyAnnotationsTable = createStudyAnnotationsTable(
            createAnnotationEdits({
                rows: [
                    { analysis: 'original-a', study: study.id, isNew: false, note: { included: true } },
                    { analysis: 'original-b', study: study.id, isNew: false, note: { included: false } },
                ],
                editedRowIndexes: new Set([0, 1]),
            })
        );

        render(<DummyComponent studyAnnotationsTable={studyAnnotationsTable} annotationHasEdits />);
        await clickSave();

        expect(useUpdateAnnotationByAnnotationAndAnalysisIds('').mutateAsync).toHaveBeenCalledWith([
            { id: 'annotation-id_copy-a', note: { included: true } },
            { id: 'annotation-id_copy-b', note: { included: false } },
        ]);
    });

    it('should throw an error for empty study points', async () => {
        const mockAnalysesWithoutPoints = mockAnalyses();
        mockAnalysesWithoutPoints[0].points = [
            {
                x: 10,
                y: undefined,
                z: undefined,
            },
            {
                x: undefined,
                y: undefined,
                z: undefined,
            },
        ];
        (useStudyAnalyses as Mock).mockReturnValue(mockAnalysesWithoutPoints);
        (useStudyHasBeenEdited as Mock).mockReturnValue(true);

        render(<DummyComponent studyAnnotationsTable={createStudyAnnotationsTable(createAnnotationEdits())} />);
        await clickSave();

        expect(useSnackbar().enqueueSnackbar).toHaveBeenCalled();
        expect(useUpdateAnnotationByAnnotationAndAnalysisIds('').mutateAsync).not.toHaveBeenCalled();
        expect(useUpdateStudyInDB()).not.toHaveBeenCalled();
    });

    it('should throw an error for a non-numeric coordinate', async () => {
        const analysesWithText = mockAnalyses();
        analysesWithText[0].points = [
            {
                x: 'left' as unknown as number,
                y: 0,
                z: 0,
            },
        ];
        (useStudyAnalyses as Mock).mockReturnValue(analysesWithText);
        (useStudyHasBeenEdited as Mock).mockReturnValue(true);

        render(<DummyComponent studyAnnotationsTable={createStudyAnnotationsTable(createAnnotationEdits())} />);
        await clickSave();

        expect(useSnackbar().enqueueSnackbar).toHaveBeenCalledWith(expect.stringContaining('non-numeric'), {
            variant: 'warning',
        });
        expect(useUpdateStudyInDB()).not.toHaveBeenCalled();
    });

    it('should flush the points table before checking for empty coordinates', async () => {
        const analysesWithPoints = mockAnalyses();
        analysesWithPoints[0].points = mockStorePoints();
        (useStudyAnalyses as Mock).mockReturnValue(analysesWithPoints);
        (useStudyHasBeenEdited as Mock).mockReturnValue(true);

        const analysesWithEmptyPoints = mockAnalyses();
        analysesWithEmptyPoints[0].points = [
            { x: 10, y: undefined, z: undefined },
            { x: undefined, y: undefined, z: undefined },
        ];
        const flushPoints = vi.fn(() => {
            (useStudyStore.getState as Mock).mockReturnValueOnce({
                study: {
                    ...useStudy(),
                    analyses: analysesWithEmptyPoints,
                },
            });
        });

        render(
            <DummyComponent
                studyAnnotationsTable={createStudyAnnotationsTable(createAnnotationEdits())}
                pointsTable={{ flushPoints }}
            />
        );
        await clickSave();

        expect(flushPoints).toHaveBeenCalled();
        expect(useSnackbar().enqueueSnackbar).toHaveBeenCalled();
        expect(useUpdateStudyInDB()).not.toHaveBeenCalled();
        expect(bumpPointsTableSeed).not.toHaveBeenCalled();
    });

    it('should POST only the edited rows when the note keys have not changed', async () => {
        const studyAnnotationsTable = createStudyAnnotationsTable(createAnnotationEdits());

        render(<DummyComponent studyAnnotationsTable={studyAnnotationsTable} annotationHasEdits />);
        await clickSave();

        expect(useUpdateStudyInDB()).not.toHaveBeenCalled();
        expect(useUpdateAnnotationById('').mutateAsync).not.toHaveBeenCalled();
        expect(useUpdateAnnotationByAnnotationAndAnalysisIds('').mutateAsync).toHaveBeenCalledWith([
            { id: 'annotation-id_analysis-2', note: { included: false } },
        ]);
        expect(studyAnnotationsTable.markSaved).toHaveBeenCalled();
        expect(setAnnotationHasEdits).toHaveBeenCalledWith(false);
        expect(bumpPointsTableSeed).not.toHaveBeenCalled();
        expect(useSnackbar().enqueueSnackbar).toHaveBeenCalledWith('Annotation saved', { variant: 'success' });
    });

    it('should PUT the whole annotation when the note keys have changed', async () => {
        const studyAnnotationsTable = createStudyAnnotationsTable(
            createAnnotationEdits({ noteKeysHaveChanged: true, editedRowIndexes: new Set() })
        );

        render(<DummyComponent studyAnnotationsTable={studyAnnotationsTable} annotationHasEdits />);
        await clickSave();

        expect(useUpdateAnnotationByAnnotationAndAnalysisIds('').mutateAsync).not.toHaveBeenCalled();
        expect(useUpdateAnnotationById('').mutateAsync).toHaveBeenCalledWith({
            argAnnotationId: 'annotation-id',
            annotation: {
                note_keys: { included: { type: EPropertyType.BOOLEAN, order: 0, default: true } },
                notes: [
                    { analysis: 'analysis-1', study: 'study-id', note: { included: true } },
                    { analysis: 'analysis-2', study: 'study-id', note: { included: false } },
                ],
            },
        });
        expect(studyAnnotationsTable.markSaved).toHaveBeenCalled();
    });

    it('should save the study and annotation when both have been edited', async () => {
        (useStudyHasBeenEdited as Mock).mockReturnValue(true);

        render(
            <DummyComponent
                studyAnnotationsTable={createStudyAnnotationsTable(createAnnotationEdits())}
                annotationHasEdits
            />
        );
        await clickSave();

        expect(useUpdateStudyInDB()).toHaveBeenCalled();
        expect(bumpPointsTableSeed).toHaveBeenCalled();
        expect(useUpdateAnnotationByAnnotationAndAnalysisIds('').mutateAsync).toHaveBeenCalled();
        expect(useSnackbar().enqueueSnackbar).toHaveBeenCalledWith('Study and annotation saved', {
            variant: 'success',
        });
    });

    it('should only save the study if the annotation has not been edited', async () => {
        (useStudyHasBeenEdited as Mock).mockReturnValue(true);

        render(
            <DummyComponent
                studyAnnotationsTable={createStudyAnnotationsTable(
                    createAnnotationEdits({ editedRowIndexes: new Set() })
                )}
            />
        );
        await clickSave();

        expect(useUpdateStudyInDB()).toHaveBeenCalled();
        expect(useUpdateAnnotationByAnnotationAndAnalysisIds('').mutateAsync).not.toHaveBeenCalled();
        expect(useUpdateAnnotationById('').mutateAsync).not.toHaveBeenCalled();
        expect(useSnackbar().enqueueSnackbar).toHaveBeenCalledWith('Study saved', { variant: 'success' });
    });

    it('should use the saved analysis id for a new analysis row', async () => {
        const existingAnalyses = mockAnalyses();
        existingAnalyses[0].points = mockStorePoints();
        const mockAnalysesWithNewAnalysis = [
            ...existingAnalyses,
            { id: 'temporary-id', name: 'new analysis', points: [], isNew: true },
        ];
        (useStudyAnalyses as Mock).mockReturnValue(mockAnalysesWithNewAnalysis);
        (useStudyHasBeenEdited as Mock).mockReturnValue(true);
        (useUpdateStudyInDB as Mock).mockReturnValue(
            vi.fn().mockResolvedValue({
                analyses: [
                    ...existingAnalyses.map((analysis, index) => ({ id: analysis.id, order: index + 1 })),
                    { id: 'saved-id', name: 'new analysis', order: mockAnalysesWithNewAnalysis.length },
                ],
            })
        );
        const studyAnnotationsTable = createStudyAnnotationsTable(
            createAnnotationEdits({
                rows: [
                    {
                        analysis: 'temporary-id',
                        analysis_name: 'new analysis',
                        study: 'study-id',
                        isNew: true,
                        note: { included: false },
                    },
                ],
                editedRowIndexes: new Set([0]),
            })
        );

        render(<DummyComponent studyAnnotationsTable={studyAnnotationsTable} annotationHasEdits />);
        await clickSave();

        expect(useUpdateAnnotationByAnnotationAndAnalysisIds('').mutateAsync).toHaveBeenCalledWith([
            { id: 'annotation-id_saved-id', note: { included: false } },
        ]);
        expect(studyAnnotationsTable.markSaved).toHaveBeenCalledWith(
            new Map([
                ...existingAnalyses.map((analysis) => [analysis.id, analysis.id] as [string, string]),
                ['temporary-id', 'saved-id'],
            ])
        );
    });

    it('should report an error and not save the annotation when the saved study is missing a sent analysis', async () => {
        (useStudyHasBeenEdited as Mock).mockReturnValue(true);
        (useUpdateStudyInDB as Mock).mockReturnValue(vi.fn().mockResolvedValue({ analyses: [] }));

        render(
            <DummyComponent
                studyAnnotationsTable={createStudyAnnotationsTable(createAnnotationEdits())}
                annotationHasEdits
            />
        );
        await clickSave();

        expect(useUpdateAnnotationByAnnotationAndAnalysisIds('').mutateAsync).not.toHaveBeenCalled();
        expect(useSnackbar().enqueueSnackbar).toHaveBeenCalledWith('There was an error saving to the database', {
            variant: 'error',
        });
    });

    it('should not mark the annotation as saved until the request resolves', async () => {
        let resolveRequest: (value: unknown) => void = () => {};
        (useUpdateAnnotationByAnnotationAndAnalysisIds('').mutateAsync as Mock).mockReturnValueOnce(
            new Promise((resolve) => {
                resolveRequest = resolve;
            })
        );
        const studyAnnotationsTable = createStudyAnnotationsTable(createAnnotationEdits());

        render(<DummyComponent studyAnnotationsTable={studyAnnotationsTable} annotationHasEdits />);
        await clickSave();

        expect(useUpdateAnnotationByAnnotationAndAnalysisIds('').mutateAsync).toHaveBeenCalled();
        expect(studyAnnotationsTable.markSaved).not.toHaveBeenCalled();
        expect(useSnackbar().enqueueSnackbar).not.toHaveBeenCalledWith('Annotation saved', { variant: 'success' });

        await act(async () => {
            resolveRequest({});
        });

        expect(studyAnnotationsTable.markSaved).toHaveBeenCalled();
        expect(useSnackbar().enqueueSnackbar).toHaveBeenCalledWith('Annotation saved', { variant: 'success' });
    });

    it('should clone the study if user does not own the study and it has been edited', async () => {
        const nonNestedMockStudyset = mockStudysetNotNested();
        const mockStudyWithSameIdInStudyset = mockStoreStudy();
        mockStudyWithSameIdInStudyset.id = (nonNestedMockStudyset.studies as string[])[0];
        (useStudy as Mock).mockReturnValue(mockStudyWithSameIdInStudyset);
        (useStudyHasBeenEdited as Mock).mockReturnValue(true);
        (useStudyUser as Mock).mockReturnValue('different-user');
        const mockAnalysesWithXYZ = mockAnalyses();
        mockAnalysesWithXYZ[0].points = mockStorePoints();
        mockAnalysesWithXYZ[0].id = 'original-analysis-id';
        (useStudyAnalyses as Mock).mockReturnValue(mockAnalysesWithXYZ);
        (API.NeurostoreServices.StudiesService.studiesIdGet as Mock).mockResolvedValueOnce({
            data: {
                analyses: [
                    { id: mockAnalyses()[0].id, source_id: 'original-analysis-id', order: 1 },
                    { id: 'cloned-second-id', source_id: mockAnalysesWithXYZ[1].id, order: 2 },
                ],
            },
        });
        const studyAnnotationsTable = createStudyAnnotationsTable(
            createAnnotationEdits({
                rows: [
                    {
                        analysis: 'original-analysis-id',
                        study: mockStudyWithSameIdInStudyset.id,
                        isNew: false,
                        note: { included: false },
                    },
                ],
                editedRowIndexes: new Set([0]),
            })
        );

        render(<DummyComponent studyAnnotationsTable={studyAnnotationsTable} annotationHasEdits />);
        await clickSave();

        expect(useUpdateStudyInDB()).not.toHaveBeenCalled();
        expect(useCreateStudy().mutateAsync).toHaveBeenCalled();
        expect(useUpdateStudyset().mutateAsync).toHaveBeenCalled();
        expect(useUpdateAnnotationByAnnotationAndAnalysisIds('').mutateAsync).toHaveBeenCalledWith([
            { id: `annotation-id_${mockAnalyses()[0].id}`, note: { included: false } },
        ]);

        const refetchQueries = useQueryClient().refetchQueries as Mock;
        const navigate = useNavigate() as Mock;
        expect(refetchQueries).toHaveBeenCalled();
        expect(navigate).toHaveBeenCalled();
        expect(refetchQueries.mock.invocationCallOrder[0]).toBeLessThan(navigate.mock.invocationCallOrder[0]);
    });
});
