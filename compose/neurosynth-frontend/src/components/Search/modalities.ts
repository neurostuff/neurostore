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
export const MODALITIES: readonly string[] = ['MRI', ...MRI_MODALITIES, ...OTHER_MODALITIES];

export const isModality = (value: string) => MODALITIES.includes(value);

export const isMRIChild = (modality: string) => (MRI_MODALITIES as readonly string[]).includes(modality);

export const getModalityLabel = (modality: string) => (modality === 'MRI' ? 'MRI (all)' : modality);
