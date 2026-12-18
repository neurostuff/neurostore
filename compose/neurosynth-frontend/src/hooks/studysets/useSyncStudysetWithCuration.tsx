import { useQueryClient } from '@tanstack/react-query';
import { mapStubsToStudysetPayload } from 'helpers/Extraction.helpers';
import { useGetStudysetNonNestedById, useIngest, useUpdateStudyset } from 'hooks';
import annotationQueries from 'hooks/annotations/annotationQueries';
import { EAnalysisType } from 'hooks/projects/Project.types';
import { BaseStudyReturnInfo } from 'hooks/studies/studyQueries.types';
import studysetQueries from 'hooks/studysets/studysetQueries';
import { BaseStudy } from 'neurostore-typescript-sdk';
import { ICurationStubStudy } from 'pages/Curation/Curation.types';
import { SearchDataType } from 'pages/Study/Study.types';
import { useState } from 'react';
import {
    useAllowEditMetaAnalyses,
    useProjectAnalysisType,
    useProjectCurationColumns,
    useProjectExtractionAnnotationId,
    useProjectExtractionStudysetId,
} from 'stores/projects/ProjectStore';

const stubToBaseStudy = (
    stub: ICurationStubStudy
): Pick<
    BaseStudy,
    'name' | 'doi' | 'pmid' | 'pmcid' | 'year' | 'description' | 'publication' | 'authors' | 'level'
> => {
    const year = Number(stub.articleYear);
    return {
        name: stub.title,
        doi: stub.doi || undefined,
        pmid: stub.pmid || undefined,
        pmcid: stub.pmcid || undefined,
        year: Number.isNaN(year) ? undefined : year,
        description: stub.abstractText,
        publication: stub.journal,
        authors: stub.authors,
        level: 'group',
    };
};

const useSyncStudysetWithCuration = () => {
    const studysetId = useProjectExtractionStudysetId();
    const annotationId = useProjectExtractionAnnotationId();
    const { data: studyset } = useGetStudysetNonNestedById(studysetId);
    const columns = useProjectCurationColumns();
    const analysisType = useProjectAnalysisType();
    const setAllowEditMetaAnalyses = useAllowEditMetaAnalyses();
    const { mutateAsync: ingest } = useIngest();
    const { mutateAsync: updateStudyset } = useUpdateStudyset();
    const queryClient = useQueryClient();
    const [isSyncing, setIsSyncing] = useState(false);

    const syncStudyset = async (): Promise<boolean> => {
        if (!studysetId || !annotationId) return false;
        setIsSyncing(true);
        try {
            const includedStubs = columns?.[columns.length - 1]?.stubStudies ?? [];
            const stubToStudyId = new Map<string, string>();
            const studiesInStudyset = new Set<string>();
            for (const assoc of studyset?.studyset_studies ?? []) {
                if (assoc.id) studiesInStudyset.add(assoc.id);
                if (assoc.curation_stub_uuid && assoc.id) stubToStudyId.set(assoc.curation_stub_uuid, assoc.id);
            }

            const existingStubPayload = includedStubs
                .filter((stub) => stubToStudyId.has(stub.id))
                .map((stub) => ({ id: stubToStudyId.get(stub.id) as string, curation_stub_uuid: stub.id }));

            const stubsNeedingIngest = includedStubs.filter((stub) => !stubToStudyId.has(stub.id));
            const returnedBaseStudies = stubsNeedingIngest.length
                ? ((await ingest(stubsNeedingIngest.map(stubToBaseStudy))).data as Array<BaseStudyReturnInfo>)
                : [];
            const newStubPayload = mapStubsToStudysetPayload(
                stubsNeedingIngest,
                returnedBaseStudies,
                studiesInStudyset,
                analysisType === EAnalysisType.IBMA ? SearchDataType.IMAGE : SearchDataType.COORDINATE
            );

            const updated = await updateStudyset({
                studysetId,
                studyset: { studies: [...existingStubPayload, ...newStubPayload] },
            });
            await queryClient.invalidateQueries({ queryKey: studysetQueries.all() });
            queryClient.invalidateQueries({ queryKey: annotationQueries.all() });
            if (updated.data.studies && updated.data.studies.length === 0) setAllowEditMetaAnalyses(false);
            return true;
        } finally {
            setIsSyncing(false);
        }
    };

    return { syncStudyset, isSyncing };
};

export default useSyncStudysetWithCuration;
