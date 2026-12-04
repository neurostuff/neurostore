import { A1, A2, A3, draft, fit, upload, type Scenario } from '../../fixtures/scenarios/build';

/** One z map on all three analyses, not grouped with anything: the system suggested it on each, and
 * reads it differently against each (it matches one analysis, matches the negative values of the next,
 * and the peaks of the third are not found). It shows as the same row on every analysis, each with a chip
 * in the map's own colour. A second, ordinary map sits in Unassigned for comparison. */
export const scenario: Scenario = {
    view: draft({
        analyses: [A1, A2, A3],
        uploads: [
            upload('shared', 'faces_houses_z.nii.gz', {
                map_type: 'z',
                on: [A1.key, A2.key, A3.key],
                fits: { a1: fit('match'), a2: fit('reversed_sign', 0.8), a3: fit('no_match', 0.1) },
            }),
            upload('lone', 'resting_z.nii.gz', { map_type: 'z' }),
        ],
    }),
};
