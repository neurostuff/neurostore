import {
    IStoreAnalysis,
    pointHasInvalidEntry,
    pointIsMissingCoordinate,
    pointIsUnset,
} from 'stores/study/StudyStore.helpers';

/**
 * A save matches analyses by name in two places: a new analysis is found in the saved study by its
 * name, and when saving makes the user's own copy of someone else's study, the annotation edits are
 * carried over to the copy's analyses by name. Only those names have to be unique. NeuroStore allows
 * duplicate names (a paper's two tables can each report "Greater reduction"), so other analyses may
 * share a name.
 *
 * @param matchesAllByName true when the save carries annotation edits over to a copy of the study.
 *     Otherwise only names shared with a new analysis count.
 */
export const hasDuplicateStudyAnalysisNames = (
    analyses: IStoreAnalysis[],
    matchesAllByName = true
): { errorMessage: string; isValid: boolean } => {
    const byName = new Map<IStoreAnalysis['name'], IStoreAnalysis[]>();
    analyses.forEach((analysis) => byName.set(analysis.name, [...(byName.get(analysis.name) || []), analysis]));

    for (const [name, sameName] of byName) {
        if (sameName.length < 2) continue;
        if (!matchesAllByName && !sameName.some((analysis) => analysis.isNew)) continue;
        const reason = matchesAllByName
            ? 'Saving makes your own copy of this study, and your annotation changes are matched to its analyses by name.'
            : 'A new analysis is matched to its saved version by name.';
        return {
            errorMessage: `Duplicate analysis name: ${name}. ${reason} Please give these analyses unique names and try again.`,
            isValid: false,
        };
    }
    return {
        errorMessage: '',
        isValid: true,
    };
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
