import { A1, A2, draft, fit, upload, type Scenario } from '../build';

/** Already submitted: the draft is locked and the page shows what was sent. */
export const scenario: Scenario = {
    view: draft({
        status: 'submitted',
        open: false,
        submitter_name: 'Ada Example',
        uploads: [
            upload('u-faces', 'faces_z.nii.gz', { path: 'group/faces_z.nii.gz', on: [A1.key], by: { a1: 'author' }, fits: { a1: fit('match') } }),
            upload('u-wm', 'wm_z.nii.gz', { path: 'group/wm_z.nii.gz', on: [A2.key], by: { a2: 'author' }, fits: { a2: fit('match') } }),
        ],
    }),
};
