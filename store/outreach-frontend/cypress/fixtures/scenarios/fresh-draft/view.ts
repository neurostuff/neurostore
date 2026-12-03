import { A1, A2, A3, draft, fit, placed, type Scenario } from '../build';

/** The link just opened: three analyses, no files, Get started not pressed yet. ``arriving`` is what the
 * server answers as each file is sent: first a chosen folder (files keyed by their path), then loose
 * files (keyed by name). */
export const scenario: Scenario = {
    view: draft({ status: 'contacted', analyses: [A1, A2, A3] }),
    arriving: {
        'results/faces/faces_z.nii.gz': {
            id: 'z-faces',
            ...placed([A1.key]),
            fits: { a1: fit('match') },
        },
        'results/faces/faces_effect.nii.gz': {
            id: 'e-faces',
            map_type: 'effect',
            kind: 'effect',
            partner_id: 'z-faces',
            partner_by: 'name',
            ...placed([A1.key]),
        },
        'results/wm/wm_z.nii.gz': { id: 'z-wm', ...placed([A2.key]), fits: { a2: fit('match') } },
        'faces_z.nii.gz': { id: 'l-faces', ...placed([A1.key]), fits: { a1: fit('match') } },
        'mystery.nii.gz': { id: 'l-mystery', map_type: 'other', kind: 'other' },
        'spmT_0001.nii': { id: 'l-spm', map_type: 't' },
    },
};
