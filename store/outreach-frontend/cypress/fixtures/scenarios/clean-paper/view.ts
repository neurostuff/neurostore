import { A1, A2, draft, fit, upload, type Scenario } from '../build';

/** Two analyses, one z map each, both suggested by the system with a good fit. Nothing to fix. */
export const scenario: Scenario = {
    view: draft({
        uploads: [
            upload('u-faces', 'faces_z.nii.gz', { path: 'group/faces_z.nii.gz', on: [A1.key], fits: { a1: fit('match') } }),
            upload('u-wm', 'wm_z.nii.gz', { path: 'group/wm_z.nii.gz', on: [A2.key], fits: { a2: fit('match') } }),
        ],
    }),
};
