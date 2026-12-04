import { A1, draft, fit, upload, type Scenario } from '../build';

/** A good map on its analysis and a file the server could not read. */
export const scenario: Scenario = {
    view: draft({
        analyses: [A1],
        uploads: [
            upload('good', 'good_z.nii.gz', { on: [A1.key], fits: { a1: fit('match') } }),
            upload('broken', 'broken.nii.gz', {
                check_status: 'problem',
                problem: 'This file is not a readable NIfTI image.',
                map_type: null,
            }),
        ],
    }),
};
