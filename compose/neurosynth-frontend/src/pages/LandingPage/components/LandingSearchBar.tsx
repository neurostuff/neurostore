import { Search } from '@mui/icons-material';
import { InputAdornment, TextField } from '@mui/material';
import LandingSearchBarStyles from './LandingSearchBar.styles';

const LandingSearchBar = () => (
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
        sx={LandingSearchBarStyles.root}
    />
);

export default LandingSearchBar;
