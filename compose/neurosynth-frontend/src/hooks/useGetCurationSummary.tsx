import { ICurationColumn } from 'pages/Curation/Curation.types';
import { useProjectCurationColumns } from 'stores/projects/ProjectStore';
import { ENeurosynthTagIds } from 'stores/projects/ProjectStore.consts';
import { useEffect, useState } from 'react';

export interface ICurationSummary {
    total: number;
    included: number;
    uncategorized: number;
    excluded: number;
    needsReview: number;
}

export const getCurationSummary = (curationColumns: ICurationColumn[]) => {
    const columns = curationColumns || [];
    const getStubs = (column: ICurationColumn | undefined) => (column?.stubStudies || []).filter((study) => !!study);

    const numTotalStudies = columns.reduce((acc, curr) => acc + getStubs(curr).length, 0);

    // all included studies are in the last column
    const includedStudiesCol = columns[columns.length - 1];
    const numIncludedStudes = !includedStudiesCol ? 0 : getStubs(includedStudiesCol).length;
    const numExcludedStudies = columns.reduce(
        (acc, curr) => acc + getStubs(curr).filter((study) => !!study.exclusionTag).length,
        0
    );
    const numNeedsReviewStudies = columns.reduce(
        (acc, curr) =>
            acc +
            getStubs(curr).filter((study) =>
                (study.tags || []).some((tag) => tag.id === ENeurosynthTagIds.NEEDS_REVIEW_TAG_ID)
            ).length,
        0
    );
    const numUncategorizedStudies = numTotalStudies - numIncludedStudes - numExcludedStudies;

    return {
        total: numTotalStudies,
        included: numIncludedStudes,
        uncategorized: numUncategorizedStudies,
        excluded: numExcludedStudies,
        needsReview: numNeedsReviewStudies,
    };
};

const useGetCurationSummary = () => {
    const columns = useProjectCurationColumns();

    const [curationSummary, setCurationSummary] = useState<ICurationSummary>({
        total: 0,
        included: 0,
        uncategorized: 0,
        excluded: 0,
        needsReview: 0,
    });

    useEffect(() => {
        setCurationSummary(() => getCurationSummary(columns || []));
    }, [columns]);

    return { ...curationSummary };
};

export default useGetCurationSummary;
