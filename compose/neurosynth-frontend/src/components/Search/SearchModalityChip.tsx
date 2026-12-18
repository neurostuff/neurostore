import { Box, Checkbox, FormControlLabel, Typography } from '@mui/material';
import { useState } from 'react';
import {
    getModalityLabel,
    isModalityTicked,
    isMRIChild,
    isMRIPartlyTicked,
    MODALITIES,
    toggleModality,
} from './modalities';
import SearchPopperChip from './SearchPopperChip';

interface ISearchModalityChip {
    value: string[];
    onApply: (modalities: string[]) => void;
}

const MAX_NAMED = 2;

const getChipValueLabel = (modalities: string[]) => {
    if (modalities.length === 0) return 'Any';
    const named = modalities.slice(0, MAX_NAMED).map(getModalityLabel).join(', ');
    return modalities.length > MAX_NAMED ? `${named} +${modalities.length - MAX_NAMED}` : named;
};

const isSameSelection = (a: string[], b: string[]) => a.length === b.length && a.every((item) => b.includes(item));

/**
 * A study matches if it was acquired with any of the selected modalities. Ticking boxes only edits a draft:
 * the search runs once, when the popper closes, so choosing several modalities is one search and not one each.
 */
const SearchModalityChip: React.FC<ISearchModalityChip> = ({ value, onApply }) => {
    const [draft, setDraft] = useState<string[]>(value);

    const handleToggle = (modality: string) => setDraft((prev) => toggleModality(prev, modality));

    return (
        <SearchPopperChip
            label={`Modality: ${getChipValueLabel(value)}`}
            onDelete={value.length > 0 ? () => onApply([]) : undefined}
            onOpen={() => setDraft(value)}
            onClose={() => {
                if (!isSameSelection(draft, value)) onApply(draft);
            }}
        >
            {() => (
                <Box sx={{ display: 'flex', flexDirection: 'column' }}>
                    <Typography variant="caption" color="text.secondary">
                        Studies acquired with any of:
                    </Typography>
                    {MODALITIES.map((modality) => (
                        <FormControlLabel
                            key={modality}
                            label={getModalityLabel(modality)}
                            sx={{
                                marginLeft: 0,
                                marginRight: 0,
                                paddingLeft: isMRIChild(modality) ? '24px' : 0,
                                paddingRight: 1,
                                borderRadius: 1,
                                '&:hover': { backgroundColor: 'action.hover' },
                            }}
                            control={
                                <Checkbox
                                    size="small"
                                    checked={isModalityTicked(draft, modality)}
                                    indeterminate={modality === 'MRI' && isMRIPartlyTicked(draft)}
                                    onChange={() => handleToggle(modality)}
                                />
                            }
                        />
                    ))}
                </Box>
            )}
        </SearchPopperChip>
    );
};

export default SearchModalityChip;
