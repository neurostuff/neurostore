import { describe, expect, it, vi } from 'vitest';
import { getCurationSummary } from 'hooks/useGetCurationSummary';
import { ICurationColumn, ICurationStubStudy } from 'pages/Curation/Curation.types';
import { ENeurosynthTagIds } from 'stores/projects/ProjectStore.consts';

vi.mock('stores/projects/ProjectStore');

const makeStub = (id: string, overrides: Partial<ICurationStubStudy> = {}) =>
    ({ id, exclusionTag: null, tags: [], ...overrides }) as ICurationStubStudy;

describe('getCurationSummary', () => {
    it('does not crash and ignores null stub studies', () => {
        const columns = [
            {
                id: 'col-1',
                name: 'Unreviewed',
                stubStudies: [
                    makeStub('a', { exclusionTag: 'excluded' }),
                    null as unknown as ICurationStubStudy,
                    makeStub('b', {
                        tags: [
                            {
                                id: ENeurosynthTagIds.NEEDS_REVIEW_TAG_ID,
                                label: 'Needs Review',
                                isExclusionTag: false,
                                isAssignable: false,
                            },
                        ],
                    }),
                ],
            },
            { id: 'col-2', name: 'Included', stubStudies: [makeStub('c'), null as unknown as ICurationStubStudy] },
        ] as ICurationColumn[];

        expect(getCurationSummary(columns)).toEqual({
            total: 3,
            included: 1,
            uncategorized: 1,
            excluded: 1,
            needsReview: 1,
        });
    });
});
