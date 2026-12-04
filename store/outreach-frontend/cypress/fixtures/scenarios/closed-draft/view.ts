import { A1, draft, fit, upload, type Scenario } from '../build';

/** Withdrawn by the team: the page says so and nothing can be changed. */
export const scenario: Scenario = {
    view: draft({
        status: 'excluded',
        open: false,
        closed_reason: 'This request has been withdrawn.',
        analyses: [A1],
        uploads: [upload('u-faces', 'faces_z.nii.gz', { on: [A1.key], fits: { a1: fit('match') } })],
    }),
};
