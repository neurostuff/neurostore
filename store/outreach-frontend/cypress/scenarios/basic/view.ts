import { A1, A2, A3, draft, fit, upload, type Scenario } from '../../fixtures/scenarios/build';

/** The everyday case, with one map of every type (t, z, F, effect, variance, other).
 *  - Faces > Houses: a t map with its effect and variance maps, suggested together (Autogrouped).
 *  - Houses > Faces: a z map the author placed and approved, and an F map the system matched.
 *  - Working memory load: nothing yet, so the submit step reminds the author.
 *  - Unassigned: a second t map with its effect map (Autogrouped), a z map and an "other" map. */
export const scenario: Scenario = {
    view: draft({
        analyses: [A1, A2, A3],
        uploads: [
            upload('t-faces', 'faces_tstat.nii.gz', { map_type: 't', on: [A1.key], fits: { a1: fit('match') } }),
            upload('c-faces', 'faces_cope.nii.gz', {
                map_type: 'effect',
                partner_id: 't-faces',
                partner_by: 'name',
                on: [A1.key],
            }),
            upload('v-faces', 'faces_varcope.nii.gz', {
                map_type: 'variance',
                partner_id: 't-faces',
                partner_by: 'name',
                on: [A1.key],
            }),
            upload('z-houses', 'houses_z.nii.gz', {
                map_type: 'z',
                on: [A2.key],
                by: { a2: 'author' },
                fits: { a2: fit('match') },
            }),
            upload('f-omni', 'omnibus_fstat.nii.gz', { map_type: 'f', on: [A2.key], fits: { a2: fit('match') } }),
            upload('t-mem', 'memory_tstat.nii.gz', { map_type: 't' }),
            upload('c-mem', 'memory_cope.nii.gz', { map_type: 'effect', partner_id: 't-mem', partner_by: 'name' }),
            upload('z-rest', 'rest_z.nii.gz', { map_type: 'z' }),
            upload('other', 'mask.nii.gz', { map_type: 'other' }),
        ],
    }),
};
