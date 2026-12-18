import { useAuth0 } from '@auth0/auth0-react';
import { Stack } from '@mui/material';
import { useGetAnnotationById, useGetStudysetNonNestedById } from 'hooks';
import {
    exclusionLabels,
    IAnnotationNote,
    IStudyPlacement,
    placements,
} from 'hooks/decisionEdits/decisionEdits.helpers';
import { useDecisionEditRecords } from 'hooks/decisionEdits/decisionEdits.records';
import useUserCanEdit from 'hooks/useUserCanEdit';
import { ICurationStubStudy } from 'pages/Curation/Curation.types';
import { useMemo } from 'react';
import {
    useProjectCurationColumns,
    useProjectCurationExclusionTags,
    useProjectCurationIsPrisma,
    useProjectCurationPrismaConfig,
    useProjectExtractionAnnotationId,
    useProjectExtractionStudysetId,
    useProjectId,
    useProjectSynthesizerReview,
    useProjectUser,
} from 'stores/projects/ProjectStore';
import { IReviewChange, screeningChanges, selectionChanges } from './ProjectReview.changes';
import {
    buildAgentScreeningRows,
    buildManualScreeningRows,
    buildSelectionRows,
    buildStudySelectionFunnel,
    computeStudysetSync,
} from './ProjectReview.model';
import DecisionsSection from './ProjectReviewDecisions';
import IncludedStudiesSection from './ProjectReviewIncludedStudies';
import MethodSection from './ProjectReviewMethod';
import ProjectStatusSection from './ProjectReviewStatus';
import StudySelectionSection from './ProjectReviewStudySelection';
import StudysetSyncAlert from './ProjectReviewStudysetSync';

const ProjectReview = () => {
    const { user } = useAuth0();
    const projectId = useProjectId();
    const projectOwner = useProjectUser();
    const canEdit = useUserCanEdit(projectOwner || undefined);
    const review = useProjectSynthesizerReview();
    const columns = useProjectCurationColumns();
    const isPrisma = useProjectCurationIsPrisma();
    const prismaConfig = useProjectCurationPrismaConfig();
    const exclusionTags = useProjectCurationExclusionTags();
    const studysetId = useProjectExtractionStudysetId();
    const annotationId = useProjectExtractionAnnotationId();

    const { data: studyset } = useGetStudysetNonNestedById(studysetId);
    const { data: annotation } = useGetAnnotationById(annotationId || undefined);

    const canReadRecords = !!projectId && !!user?.sub && user.sub === projectOwner;
    const { byKey: recordsByKey } = useDecisionEditRecords(projectId, canReadRecords);

    const labels = useMemo(() => exclusionLabels(prismaConfig, exclusionTags), [prismaConfig, exclusionTags]);

    const reviewChanges = useMemo(() => {
        if (!review) {
            return {
                abstract: new Map<string, IReviewChange>(),
                fulltext: new Map<string, IReviewChange>(),
                selection: new Map<string, IReviewChange>(),
            };
        }
        const byPmid = new Map<string, IStudyPlacement>();
        placements(columns, labels).forEach(({ pmid, placement }) => {
            if (pmid) byPmid.set(pmid, placement);
        });
        const notes = (annotation as { notes?: IAnnotationNote[] } | undefined)?.notes;
        return {
            abstract: screeningChanges(review.stages.abstract.decisions, 'abstract', byPmid, recordsByKey),
            fulltext: screeningChanges(review.stages.fulltext.decisions, 'fulltext', byPmid, recordsByKey),
            selection: selectionChanges(review.selections, notes, review.studies, recordsByKey),
        };
    }, [review, columns, labels, annotation, recordsByKey]);

    const funnel = useMemo(
        () =>
            buildStudySelectionFunnel({
                review,
                columns,
                isPrisma,
                prismaConfig,
                exclusionTags,
                abstractChanges: reviewChanges.abstract,
                fulltextChanges: reviewChanges.fulltext,
            }),
        [review, columns, isPrisma, prismaConfig, exclusionTags, reviewChanges.abstract, reviewChanges.fulltext]
    );

    const includedStubs: ICurationStubStudy[] = useMemo(() => {
        if (columns && columns.length > 0) {
            return columns[columns.length - 1]?.stubStudies ?? [];
        }
        return [];
    }, [columns]);

    const studysetSync = useMemo(
        () =>
            computeStudysetSync({
                includedStubs,
                studysetStudies: studyset?.studyset_studies,
            }),
        [includedStubs, studyset?.studyset_studies]
    );

    const abstractRows = useMemo(() => {
        if (review) {
            return buildAgentScreeningRows({
                decisions: review.stages.abstract.decisions,
                stage: 'abstract',
                columns,
                prismaConfig,
                exclusionTags,
                changes: reviewChanges.abstract,
                recordsByKey,
                currentUserSub: user?.sub,
            });
        }
        if (columns && columns.length >= 2) {
            return buildManualScreeningRows({
                columns,
                prismaStage: isPrisma ? 'abstract' : undefined,
                prismaConfig,
                exclusionTags,
                recordsByKey,
                currentUserSub: user?.sub,
            });
        }
        return [];
    }, [review, columns, isPrisma, prismaConfig, exclusionTags, reviewChanges.abstract, recordsByKey, user?.sub]);

    const fulltextRows = useMemo(() => {
        if (review) {
            return buildAgentScreeningRows({
                decisions: review.stages.fulltext.decisions,
                stage: 'fulltext',
                columns,
                prismaConfig,
                exclusionTags,
                changes: reviewChanges.fulltext,
                recordsByKey,
                currentUserSub: user?.sub,
            });
        }
        if (columns && columns.length >= 4 && isPrisma) {
            return buildManualScreeningRows({
                columns,
                prismaStage: 'fulltext',
                prismaConfig,
                exclusionTags,
                recordsByKey,
                currentUserSub: user?.sub,
            });
        }
        return [];
    }, [review, columns, isPrisma, prismaConfig, exclusionTags, reviewChanges.fulltext, recordsByKey, user?.sub]);

    const selectionRows = useMemo(() => {
        if (!review) return [];
        const notes = (annotation as { notes?: IAnnotationNote[] } | undefined)?.notes;
        return buildSelectionRows({
            selections: review.selections,
            studyNames: review.studies,
            notes,
            changes: reviewChanges.selection,
            recordsByKey,
        });
    }, [review, annotation, reviewChanges.selection, recordsByKey]);

    return (
        <Stack spacing={3}>
            <StudysetSyncAlert sync={studysetSync} canEdit={canEdit} />
            <ProjectStatusSection review={review} funnel={funnel} selectionRows={selectionRows} />
            <StudySelectionSection funnel={funnel} />
            <IncludedStudiesSection includedStubs={includedStubs} review={review} />
            <DecisionsSection
                review={review}
                abstractRows={abstractRows}
                fulltextRows={fulltextRows}
                selectionRows={selectionRows}
                labels={labels}
                canEdit={canEdit}
                canReadRecords={canReadRecords}
            />
            <MethodSection review={review} />
        </Stack>
    );
};

export default ProjectReview;
