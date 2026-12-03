import { A1, A2, draft, fit, upload, type Scenario } from '../build';

/** Two analyses. On Faces > Houses a t map with its effect and variance maps, suggested together; in
 * Unassigned a second t map with its effect map; on Houses > Faces one lone z map. */
export const scenario: Scenario = {
    view: draft({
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
            upload('t-mem', 'memory_tstat.nii.gz', { map_type: 't' }),
            upload('c-mem', 'memory_cope.nii.gz', { map_type: 'effect', partner_id: 't-mem', partner_by: 'name' }),
            upload('z-rest', 'rest_z.nii.gz', { on: [A2.key], fits: { a2: fit('match') } }),
        ],
    }),
};
