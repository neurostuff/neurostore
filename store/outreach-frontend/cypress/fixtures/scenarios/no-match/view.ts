import { A1, A2, A3, draft, fit, upload, type Scenario } from '../build';

/** Three analyses. A map on Faces > Houses whose peaks were not found, a thresholded one beside it, two
 * unassigned maps, and two analyses with no map: every kind of reminder the submit step has. */
export const scenario: Scenario = {
    view: draft({
        analyses: [A1, A2, A3],
        uploads: [
            upload('nm-a', 'nomatch_a.nii.gz', { on: [A1.key], fits: { a1: fit('no_match', 0.1) } }),
            upload('nm-thr', 'thresholded.nii.gz', { on: [A1.key], thresholded: true, fits: { a1: fit('match') } }),
            upload('nm-1', 'loose_one.nii.gz', { fits: { a1: fit('no_match', 0.1), a2: fit('no_match', 0.05) } }),
            upload('nm-2', 'loose_two.nii.gz', { fits: { a2: fit('no_match', 0.1) } }),
        ],
    }),
};
