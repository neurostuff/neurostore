import { beforeEach, describe, expect, it, vi } from 'vitest';
import { baseStudiesSearchHelper } from './useGetBaseStudies.helpers';
import studyQueries from './studyQueries';
import analysisQueries from 'hooks/analyses/analysisQueries';

const mocks = vi.hoisted(() => ({
    studiesIdGet: vi.fn().mockResolvedValue({ data: {} }),
    baseStudiesIdGet: vi.fn().mockResolvedValue({ data: {} }),
    baseStudiesGet: vi.fn().mockResolvedValue({ data: {} }),
    analysesIdGet: vi.fn().mockResolvedValue({ data: {} }),
}));

vi.mock('api/api.config', () => ({
    default: {
        NeurostoreServices: {
            StudiesService: { studiesIdGet: mocks.studiesIdGet },
            BaseStudiesService: { baseStudiesIdGet: mocks.baseStudiesIdGet, baseStudiesGet: mocks.baseStudiesGet },
            AnalysesService: { analysesIdGet: mocks.analysesIdGet },
        },
    },
}));

// the SDK's GET methods take positional arguments, so a parameter added in the middle shifts every
// later argument without a type error when the types happen to line up. These pin the positions.
describe('positional SDK calls', () => {
    beforeEach(() => vi.clearAllMocks());

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const run = (options: any) => options.queryFn({});

    it('requests studies by id as (id, data_sources, nested)', async () => {
        await run(studyQueries.studies.byIdNested('s1'));
        expect(mocks.studiesIdGet).toHaveBeenLastCalledWith('s1', undefined, true);
        await run(studyQueries.studies.byIdNonNested('s1'));
        expect(mocks.studiesIdGet).toHaveBeenLastCalledWith('s1', undefined, false);
    });

    it('requests base studies by id as (id, data_sources, flat, info, nested)', async () => {
        await run(studyQueries.baseStudies.byIdNested('b1'));
        expect(mocks.baseStudiesIdGet).toHaveBeenLastCalledWith('b1', undefined, false, false, true);
        await run(studyQueries.baseStudies.byIdNonNested('b1'));
        expect(mocks.baseStudiesIdGet).toHaveBeenLastCalledWith('b1', undefined, false, false, false);
        await run(studyQueries.baseStudies.byIdFlat('b1'));
        expect(mocks.baseStudiesIdGet).toHaveBeenLastCalledWith('b1', undefined, true, false, false);
        await run(studyQueries.baseStudies.byIdInfo('b1'));
        expect(mocks.baseStudiesIdGet).toHaveBeenLastCalledWith('b1', undefined, false, true, false);
    });

    it('requests an analysis by id as (id, data_sources, nested)', async () => {
        await run(analysisQueries.analyses.byId('a1'));
        expect(mocks.analysesIdGet).toHaveBeenLastCalledWith('a1', undefined, true);
    });

    it('passes the selected modalities to the modality parameter', async () => {
        await baseStudiesSearchHelper({ modality: ['fMRI', 'EEG'] });
        expect(mocks.baseStudiesGet.mock.calls[0][8]).toEqual(['fMRI', 'EEG']);
    });

    it('leaves the modality parameter out when none are selected', async () => {
        await baseStudiesSearchHelper({ modality: [] });
        expect(mocks.baseStudiesGet.mock.calls[0][8]).toBeUndefined();
    });

    it('passes the base study search criteria to the right parameters', async () => {
        await baseStudiesSearchHelper({
            isNested: true,
            genericSearchStr: 'pain',
            pageOfResults: 3,
            pageSize: 25,
            descOrder: false,
            nameSearch: 'title',
            authorSearch: 'smith',
            journalSearch: 'nature',
            pmid: '123',
            doi: '10.1/x',
            flat: true,
            info: false,
        });
        const args = mocks.baseStudiesGet.mock.calls[0];
        const byName = {
            data_sources: args[0],
            nested: args[1],
            modality: args[8],
            search: args[17],
            search_full_text: args[18],
            page: args[20],
            desc: args[21],
            page_size: args[22],
            name: args[23],
            authors: args[25],
            publication: args[30],
            journal_id: args[31],
            pmid: args[32],
            doi: args[33],
            flat: args[35],
            info: args[36],
        };
        expect(byName).toEqual({
            data_sources: undefined,
            nested: true,
            modality: undefined,
            search: 'pain',
            search_full_text: undefined,
            page: 3,
            desc: false,
            page_size: 25,
            name: 'title',
            authors: 'smith',
            publication: 'nature',
            journal_id: undefined,
            pmid: '123',
            doi: '10.1/x',
            flat: true,
            info: false,
        });
    });
});
