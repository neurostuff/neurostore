import { A1, A2, draft, type Scenario } from '../build';

/** An empty, started draft; the maps/ folder holds files that are not NIfTI (a text file, a csv, a
 * ".nii.txt") and one valid map to send among them. */
export const scenario: Scenario = {
    view: draft({ analyses: [A1, A2] }),
    arriving: { 'valid_z.nii.gz': { id: 'valid' } },
};
