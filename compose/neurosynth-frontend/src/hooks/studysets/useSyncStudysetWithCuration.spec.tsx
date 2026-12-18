import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { useGetStudysetNonNestedById, useIngest, useUpdateStudyset } from 'hooks';
import { ReactNode } from 'react';
import { useProjectCurationColumns, useProjectExtractionStudysetId } from 'stores/projects/ProjectStore';
import { Mock } from 'vitest';
import useSyncStudysetWithCuration from './useSyncStudysetWithCuration';

vi.mock('hooks');
vi.mock('stores/projects/ProjectStore');

const stub = (id: string, pmid: string) => ({ id, pmid, title: `Study ${pmid}`, articleYear: '2020', tags: [] });

const sync = async () => {
    const queryClient = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useSyncStudysetWithCuration(), { wrapper });
    let synced: boolean | undefined;
    await act(async () => {
        synced = await result.current.syncStudyset();
    });
    return synced;
};

describe('useSyncStudysetWithCuration', () => {
    const ingest = vi.fn();
    const updateStudyset = vi.fn();

    beforeEach(() => {
        ingest.mockReset().mockResolvedValue({
            data: [{ id: 'base-b', versions: [{ id: 'study-b', has_coordinates: true }] }],
        });
        updateStudyset.mockReset().mockResolvedValue({ data: { studies: ['study-a', 'study-b'] } });
        (useIngest as Mock).mockReturnValue({ mutateAsync: ingest });
        (useUpdateStudyset as Mock).mockReturnValue({ mutateAsync: updateStudyset });
        (useProjectExtractionStudysetId as Mock).mockReturnValue('studyset-id');
        (useProjectCurationColumns as Mock).mockReturnValue([
            { id: 'screening', name: 'Screening', stubStudies: [stub('stub-x', '9')] },
            { id: 'included', name: 'Included', stubStudies: [stub('stub-a', '1'), stub('stub-b', '2')] },
        ]);
        (useGetStudysetNonNestedById as Mock).mockReturnValue({
            data: {
                studyset_studies: [
                    { id: 'study-a', curation_stub_uuid: 'stub-a' },
                    { id: 'study-x', curation_stub_uuid: 'stub-x' },
                ],
            },
        });
    });

    it('keeps linked included studies, ingests the new ones and drops the excluded', async () => {
        expect(await sync()).toBe(true);

        expect(ingest).toHaveBeenCalledWith([
            expect.objectContaining({ name: 'Study 2', pmid: '2', year: 2020, level: 'group' }),
        ]);
        expect(updateStudyset).toHaveBeenCalledWith({
            studysetId: 'studyset-id',
            studyset: {
                studies: [
                    { id: 'study-a', curation_stub_uuid: 'stub-a' },
                    { id: 'study-b', curation_stub_uuid: 'stub-b' },
                ],
            },
        });
    });

    it('does nothing without a studyset', async () => {
        (useProjectExtractionStudysetId as Mock).mockReturnValue(undefined);

        expect(await sync()).toBe(false);
        expect(updateStudyset).not.toHaveBeenCalled();
    });
});
