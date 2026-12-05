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
