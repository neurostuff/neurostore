import { A1, A2, draft, fit, upload, type Scenario } from '../build';

/** One map the matcher read as left/right swapped, one that matches. */
export const scenario: Scenario = {
    view: draft({
        uploads: [
            upload('flip', 'flipped_z.nii.gz', { on: [A1.key], fits: { a1: fit('lr_flip', 0.7) } }),
            upload('ok', 'ok_z.nii.gz', { on: [A2.key], fits: { a2: fit('match') } }),
        ],
    }),
};
