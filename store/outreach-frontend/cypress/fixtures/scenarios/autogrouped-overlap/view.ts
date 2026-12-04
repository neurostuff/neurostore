import { A1, A2, draft, fit, upload, type Scenario } from '../build';

/** A t map on Faces > Houses with its effect map, which sits on both analyses. Moving the grouping onto
 * Houses > Faces lands the effect map on an analysis it already holds. */
export const scenario: Scenario = {
    view: draft({
        uploads: [
            upload('t-ov', 'ov_tstat.nii.gz', { map_type: 't', on: [A1.key], fits: { a1: fit('match') } }),
            upload('c-ov', 'ov_cope.nii.gz', {
                map_type: 'effect',
                partner_id: 't-ov',
                partner_by: 'name',
                on: [A1.key, A2.key],
            }),
        ],
    }),
};
