import { draft, upload, type Scenario } from '../build';

/** The author sent only effect maps: no t/z map to pair with, so each is a map of its own in Unassigned. */
export const scenario: Scenario = {
    view: draft({
        uploads: [
            upload('e-a', 'effect_a.nii.gz', { map_type: 'effect' }),
            upload('e-b', 'effect_b.nii.gz', { map_type: 'effect' }),
        ],
    }),
};
