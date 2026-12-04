import { A1, draft, upload, type Scenario } from '../build';

/** A draft whose limit is four files and which already holds three, for one analysis. Choosing three more
 * fits one and leaves two out, and the fourth file pushes the page past three maps per analysis. */
export const scenario: Scenario = {
    view: draft({
        analyses: [A1],
        limits: { max_files: 4, max_file_bytes: 200 * 1024 * 1024, extensions: ['.nii.gz', '.nii'], map_types: ['t', 'z', 'f', 'effect', 'variance', 'other'] },
        uploads: [
            upload('c1', 'cap_1.nii.gz', { on: [A1.key], by: { a1: 'author' } }),
            upload('c2', 'cap_2.nii.gz', { on: [A1.key], by: { a1: 'author' } }),
            upload('c3', 'cap_3.nii.gz', { on: [A1.key], by: { a1: 'author' } }),
        ],
    }),
    arriving: { 'cap_4.nii.gz': { id: 'c4' }, 'cap_5.nii.gz': { id: 'c5' }, 'cap_6.nii.gz': { id: 'c6' } },
};
