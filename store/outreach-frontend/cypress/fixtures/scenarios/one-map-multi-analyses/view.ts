import { A1, A2, A3, draft, fit, upload, type Scenario } from '../build';

/** One file on two analyses (suggested on both, as a map holding both directions of a contrast is), and a
 * different file on a third analysis alone, placed by the author. */
export const scenario: Scenario = {
    view: draft({
        analyses: [A1, A2, A3],
        uploads: [
            upload('both', 'both_dirs_t.nii.gz', {
                map_type: 't',
                on: [A1.key, A2.key],
                fits: { a1: fit('match'), a2: fit('reversed_sign', 0.8) },
            }),
            upload('single', 'single_z.nii.gz', { on: [A3.key], by: { a3: 'author' }, fits: { a3: fit('match') } }),
        ],
    }),
};
