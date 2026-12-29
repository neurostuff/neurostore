import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EImportMode, ICurationStubStudy } from 'pages/Curation/Curation.types';
import ImportFinalize from 'pages/CurationImport/components/ImportFinalize';
import { useProjectStore } from 'stores/projects/ProjectStore';
import { disposeAllProjectSaveQueues, peekProjectSaveQueue } from 'stores/projects/ProjectStore.saveQueue';

vi.mock('api/api.config', () => ({
    default: { NeurosynthServices: { ProjectsService: {} } },
}));
vi.mock('pages/CurationImport/components/ImportFinalizeReview', () => ({ default: () => null }));

const stub = (id: string, title: string) =>
    ({
        id,
        title,
        authors: '',
        keywords: '',
        pmid: '',
        pmcid: '',
        doi: '',
        articleYear: undefined,
        journal: '',
        abstractText: '',
        articleLink: '',
        exclusionTag: null,
        identificationSource: { id: 'src', label: 'PubMed' },
        tags: [],
        neurostoreId: undefined,
        searchTerm: '',
    }) as unknown as ICurationStubStudy;

describe('ImportFinalize', () => {
    beforeEach(() => {
        disposeAllProjectSaveQueues();
        useProjectStore.getState().clearProjectStore();
        useProjectStore.getState().initProjectStore({
            id: 'p1',
            updated_at: '2026-12-04T10:00:00Z',
            provenance: {
                ...useProjectStore.getState().provenance,
                curationMetadata: {
                    ...useProjectStore.getState().provenance.curationMetadata,
                    columns: [
                        { id: 'c1', name: 'Identification', stubStudies: [stub('old', 'Old study')] },
                        { id: 'c2', name: 'Screening', stubStudies: [] },
                    ],
                },
            },
        } as never);
    });

    afterEach(() => {
        disposeAllProjectSaveQueues();
    });

    it('queues the new import, then adds its stubs to the top of the first column', async () => {
        render(
            <ImportFinalize
                importMode={EImportMode.MANUAL_CREATE}
                onNavigate={vi.fn()}
                stubs={[stub('n1', 'New one'), stub('n2', 'New two')]}
                unimportedStubs={[]}
                searchCriteria={undefined}
                fileName={undefined}
            />
        );
        await userEvent.click(screen.getByText('Import'));

        const { columns, imports } = useProjectStore.getState().provenance.curationMetadata;
        expect(imports).toHaveLength(1);
        expect(columns[0].stubStudies.map((x) => x.id)).toEqual(['n1', 'n2', 'old']);
        expect(columns[0].stubStudies[0].importId).toBe(imports[0].id);
        expect(peekProjectSaveQueue('p1')?.getSnapshot().pendingCount).toBe(3);
    });
});
