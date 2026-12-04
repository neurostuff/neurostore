import { A1, A2, A3, draft, fit, upload, type Scenario } from '../../fixtures/scenarios/build';

/** One t map on two analyses (a map holding both directions of a contrast), autogrouped with its effect
 * map: the effect map follows the t map onto both analyses, so each analysis shows an Autogrouped container
 * with both maps. A lone z map sits on the third analysis. */
export const scenario: Scenario = {
    view: draft({
        analyses: [A1, A2, A3],
        uploads: [
            upload('t-both', 'faces_houses_tstat.nii.gz', {
                map_type: 't',
                on: [A1.key, A2.key],
                fits: { a1: fit('match'), a2: fit('reversed_sign', 0.8) },
            }),
            upload('c-both', 'faces_houses_cope.nii.gz', {
                map_type: 'effect',
                partner_id: 't-both',
                partner_by: 'name',
                on: [A1.key, A2.key],
            }),
            upload('z-wm', 'working_memory_z.nii.gz', { on: [A3.key], fits: { a3: fit('match') } }),
        ],
    }),
};
