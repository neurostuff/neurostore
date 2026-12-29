import { Search } from '@mui/icons-material';
import { InputAdornment, TextField } from '@mui/material';
import HubSearchBarStyles from './HubSearchBar.styles';

const HubSearchBar = () => (
    <TextField
        fullWidth
        placeholder="Search for brain maps, tasks, or terms…"
        inputProps={{ 'aria-label': 'Search brain maps' }}
        InputProps={{
            startAdornment: (
                <InputAdornment position="start">
                    <Search sx={{ color: 'primary.main' }} />
                </InputAdornment>
            ),
        }}
        sx={HubSearchBarStyles.root}
    />
);

export default HubSearchBar;
