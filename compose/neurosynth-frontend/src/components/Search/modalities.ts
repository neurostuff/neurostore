/**
 * The acquisition modalities the base-study search can filter on. These are study_schema's `Modality`
 * values, spelled as the backend spells them; it refuses any other value.
 */
export const MRI_MODALITIES = ['fMRI', 'sMRI', 'dMRI', 'MRS'] as const;

export const OTHER_MODALITIES = [
    'EEG',
    'iEEG',
    'fNIRS',
    'PET',
    'MEG',
    'SPECT',
    'CT',
    'physiological',
    'other',
] as const;

/** `MRI` comes first: the backend also matches every MRI_MODALITIES value when it is selected. */
export const MODALITIES = ['MRI', ...MRI_MODALITIES, ...OTHER_MODALITIES] as const;

export type Modality = (typeof MODALITIES)[number];

export const isModality = (value: string): value is Modality => (MODALITIES as readonly string[]).includes(value);

export const isMRIChild = (modality: string) => (MRI_MODALITIES as readonly string[]).includes(modality);

export const getModalityLabel = (modality: string) => (modality === 'MRI' ? 'MRI (all)' : modality);

const hasEveryMRIChild = (selection: string[]) => MRI_MODALITIES.every((child) => selection.includes(child));

/**
 * A selection holds `MRI` or some of its children, never both, because `MRI` already matches every child.
 * Ticking all four children becomes `MRI`, which also matches papers tagged plain MRI.
 */
export const normalizeModalities = (selection: string[]) =>
    selection.includes('MRI') || hasEveryMRIChild(selection)
        ? ['MRI', ...selection.filter((item) => item !== 'MRI' && !isMRIChild(item))]
        : selection;

/** Whether a modality's box shows ticked: an MRI child is ticked when `MRI` is selected. */
export const isModalityTicked = (selection: string[], modality: string) =>
    selection.includes(modality) || (isMRIChild(modality) && selection.includes('MRI'));

/** `MRI` shows partly ticked when some, but not all, of its children are selected. */
export const isMRIPartlyTicked = (selection: string[]) =>
    !selection.includes('MRI') && MRI_MODALITIES.some((child) => selection.includes(child));

export const toggleModality = (selection: string[], modality: string) => {
    if (modality === 'MRI') {
        const withoutMRI = selection.filter((item) => item !== 'MRI' && !isMRIChild(item));
        return selection.includes('MRI') ? withoutMRI : ['MRI', ...withoutMRI];
    }
    if (isMRIChild(modality) && selection.includes('MRI')) {
        const otherChildren = MRI_MODALITIES.filter((child) => child !== modality);
        return [...selection.filter((item) => item !== 'MRI'), ...otherChildren];
    }
    return normalizeModalities(
        selection.includes(modality) ? selection.filter((item) => item !== modality) : [...selection, modality]
    );
};
