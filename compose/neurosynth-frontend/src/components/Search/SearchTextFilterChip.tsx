import { FilterList } from '@mui/icons-material';
import { Box, Button, TextField } from '@mui/material';
import { useState } from 'react';
import SearchPopperChip from './SearchPopperChip';

interface ISearchTextFilterChip {
    /** capitalised field name, e.g. "Authors" */
    field: string;
    /** undefined while the filter is not set (rendered as a dashed chip); a set filter is filled grey */
    value: string | undefined;
    onApply: (value: string) => void;
    onRemove: () => void;
}

const TextFilterEditor: React.FC<ISearchTextFilterChip & { close: () => void }> = ({
    field,
    value,
    onApply,
    onRemove,
    close,
}) => {
    const [text, setText] = useState(value ?? '');

    const handleApply = () => {
        const trimmed = text.trim();
        if (!trimmed) return;
        onApply(trimmed);
        close();
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '280px' }}>
            <TextField
                autoFocus
                size="small"
                label={field}
                value={text}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        handleApply();
                    }
                }}
            />
            <Box sx={{ display: 'flex', justifyContent: value ? 'space-between' : 'flex-end' }}>
                {value && (
                    <Button
                        size="small"
                        color="error"
                        onClick={() => {
                            onRemove();
                            close();
                        }}
                    >
                        Remove
                    </Button>
                )}
                <Button size="small" variant="contained" disableElevation onClick={handleApply}>
                    Apply
                </Button>
            </Box>
        </Box>
    );
};

const SearchTextFilterChip: React.FC<ISearchTextFilterChip> = ({ field, value, onApply, onRemove }) => (
    <SearchPopperChip
        ghost={!value}
        color="default"
        icon={<FilterList sx={{ fontSize: 16 }} />}
        label={value ? `${field}: ${value}` : field}
        onDelete={value ? onRemove : undefined}
    >
        {(close) => (
            <TextFilterEditor field={field} value={value} onApply={onApply} onRemove={onRemove} close={close} />
        )}
    </SearchPopperChip>
);

export default SearchTextFilterChip;
