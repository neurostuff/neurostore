import { EImportMode } from 'pages/Curation/Curation.types';
import { SearchCriteria } from 'pages/Study/Study.types';
import { describe, expect, it } from 'vitest';
import { generateDefaultImportName } from './ImportFinalize';

const nameFor = (criteria: Partial<SearchCriteria>) =>
    generateDefaultImportName(EImportMode.NEUROSTORE_IMPORT, [], { ...new SearchCriteria(), ...criteria }, undefined);

describe('generateDefaultImportName for a neurostore import', () => {
    it('names a modality-only search after its modalities', () => {
        expect(nameFor({ modality: ['fMRI', 'EEG'] })).toBe('modality fMRI, EEG');
    });

    it('appends the modalities to the rest of the search', () => {
        expect(nameFor({ genericSearchStr: 'pain', modality: ['PET'] })).toBe('pain for modality PET');
    });

    it('leaves the name alone when no modality is selected', () => {
        expect(nameFor({ genericSearchStr: 'pain' })).toBe('pain');
    });
});
