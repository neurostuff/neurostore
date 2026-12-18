import { ArrowDownward, ArrowDropDown, ArrowUpward } from '@mui/icons-material';
import { Box, Button, Divider, MenuItem, Popover, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { SortBy, SortByEnumToString, STUDY_SORT_OPTIONS } from 'pages/Study/Study.types';
import { useState } from 'react';

interface IStudiesSearchSortButton {
    sortBy: SortBy;
    descOrder: boolean;
    onSelectSort: (sortBy: SortBy) => void;
    onSelectDescOrder: (descOrder: boolean) => void;
}

const StudiesSearchSortButton: React.FC<IStudiesSearchSortButton> = ({
    sortBy,
    descOrder,
    onSelectSort,
    onSelectDescOrder,
}) => {
    const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);

    return (
        <>
            <Button
                color="inherit"
                endIcon={<ArrowDropDown />}
                onClick={(event) => setAnchorEl(event.currentTarget)}
                aria-label={`Sort by ${SortByEnumToString[sortBy]}, ${descOrder ? 'descending' : 'ascending'}`}
                sx={{ whiteSpace: 'nowrap', borderRadius: 0, minWidth: '170px', margin: '-4px -4px -4px 0' }}
            >
                {SortByEnumToString[sortBy]} {descOrder ? '↓' : '↑'}
            </Button>
            <Popover
                open={!!anchorEl}
                anchorEl={anchorEl}
                onClose={() => setAnchorEl(null)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
                PaperProps={{ sx: { width: anchorEl?.offsetWidth } }}
            >
                <Box sx={{ padding: '8px' }}>
                    <Typography variant="overline" color="text.secondary">
                        Sort by
                    </Typography>
                    {STUDY_SORT_OPTIONS.map((option) => (
                        <MenuItem key={option} dense selected={sortBy === option} onClick={() => onSelectSort(option)}>
                            {SortByEnumToString[option]}
                        </MenuItem>
                    ))}
                    <Divider sx={{ margin: '8px 0' }} />
                    <ToggleButtonGroup
                        exclusive
                        fullWidth
                        size="small"
                        value={descOrder ? 'desc' : 'asc'}
                        onChange={(_event, value) => value && onSelectDescOrder(value === 'desc')}
                    >
                        <ToggleButton value="asc">
                            <ArrowUpward fontSize="small" />
                            &nbsp;ASC
                        </ToggleButton>
                        <ToggleButton value="desc">
                            <ArrowDownward fontSize="small" />
                            &nbsp;DESC
                        </ToggleButton>
                    </ToggleButtonGroup>
                </Box>
            </Popover>
        </>
    );
};

export default StudiesSearchSortButton;
