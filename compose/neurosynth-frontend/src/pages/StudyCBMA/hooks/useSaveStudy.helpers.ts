import { AnalysisReturn } from 'neurostore-typescript-sdk';
import {
    IStoreAnalysis,
    pointHasInvalidEntry,
    pointIsMissingCoordinate,
    pointIsUnset,
} from 'stores/study/StudyStore.helpers';

/**
 * The saved analysis each analysis sent in a study save became, keyed by the id the store had for it.
 *
 * - An analysis that already existed keeps its id, or, in a copy of someone else's study, is the copy's
 *   analysis whose source_id is that id.
 * - A new analysis has only a temporary id. It is the saved analysis with the order it was sent with:
 *   storeAnalysesToStudyAnalyses sends each analysis's position plus one, and NeuroStore keeps it.
 *
 * Nothing is matched by name, so analyses may share a name.
 */
export const savedAnalysisIdsBySentId = (
    sentAnalyses: IStoreAnalysis[],
    savedAnalyses: AnalysisReturn[]
): Map<string, string> => {
    const saved = savedAnalyses.filter((analysis): analysis is AnalysisReturn & { id: string } => !!analysis.id);
    const byId = new Map(saved.map((analysis) => [analysis.id, analysis.id]));
    const bySourceId = new Map(
        saved.filter((analysis) => analysis.source_id).map((analysis) => [analysis.source_id as string, analysis.id])
    );
    const byOrder = new Map(
        saved.filter((analysis) => typeof analysis.order === 'number').map((analysis) => [analysis.order, analysis.id])
    );

    const savedIds = new Map<string, string>();
    sentAnalyses.forEach((analysis, index) => {
        if (!analysis.id) return;
        const savedId = analysis.isNew
            ? byOrder.get(index + 1)
            : (byId.get(analysis.id) ?? bySourceId.get(analysis.id) ?? byOrder.get(index + 1));
        if (savedId) savedIds.set(analysis.id, savedId);
    });
    return savedIds;
};

// If every point is empty, the analysis is empty and we treat it as such. We raise the error
// if there is at least one point that is not empty.
export const hasMissingPointInfo = (analyses: IStoreAnalysis[]): { errorMessage: string; isValid: boolean } => {
    for (let i = 0; i < analyses.length; i++) {
        const analysis = analyses[i];
        if (analysis.points.every(pointIsUnset)) continue;

        if (analysis.points.some(pointIsMissingCoordinate))
            return {
                errorMessage: `Analysis ${analysis.name} has empty coordinates. Please add coordinates and try again.`,
                isValid: false,
            };
    }
    return {
        errorMessage: '',
        isValid: true,
    };
};

export const pointFieldsAreValidTypes = (analyses: IStoreAnalysis[]): { errorMessage: string; isValid: boolean } => {
    for (let i = 0; i < analyses.length; i++) {
        const analysis = analyses[i];
        if (analysis.points.some(pointHasInvalidEntry)) {
            return {
                errorMessage: `Analysis ${analysis.name} has a non-numeric value. X, Y, Z, value, and cluster size must be numbers.`,
                isValid: false,
            };
        }
    }
    return {
        errorMessage: '',
        isValid: true,
    };
};
