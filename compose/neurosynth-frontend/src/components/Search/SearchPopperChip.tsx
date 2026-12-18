import { ArrowDropDown } from '@mui/icons-material';
import { Box, Chip, Popover } from '@mui/material';
import { ReactElement, ReactNode, useState } from 'react';

interface ISearchPopperChip {
    label: string;
    /** render prop for the popper body; `close` dismisses the popper */
    children: (close: () => void) => ReactNode;
    /** a dashed, outlined chip for a filter that is not set yet, instead of a filled one */
    ghost?: boolean;
    /** the fill once the chip is not a ghost: primary, or grey for `default` */
    color?: 'primary' | 'default';
    icon?: ReactElement;
    onDelete?: () => void;
    onOpen?: () => void;
    /** runs when the popper is dismissed, for filters that apply on close */
    onClose?: () => void;
}

const SearchPopperChip: React.FC<ISearchPopperChip> = ({
    label,
    children,
    ghost = false,
    color = 'primary',
    icon = <ArrowDropDown />,
    onDelete,
    onOpen,
    onClose,
}) => {
    const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);

    return (
        <>
            <Chip
                clickable
                color={ghost ? 'default' : color}
                variant={ghost ? 'outlined' : 'filled'}
                icon={icon}
                label={label}
                onDelete={onDelete}
                onClick={(event) => {
                    setAnchorEl(event.currentTarget);
                    onOpen?.();
                }}
                sx={{
                    borderRadius: '8px',
                    marginRight: '6px',
                    marginBottom: '4px',
                    ...(ghost && { borderStyle: 'dashed' }),
                }}
            />
            <Popover
                open={!!anchorEl}
                anchorEl={anchorEl}
                onClose={() => {
                    setAnchorEl(null);
                    onClose?.();
                }}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
            >
                <Box sx={{ padding: '12px', minWidth: '220px' }}>{children(() => setAnchorEl(null))}</Box>
            </Popover>
        </>
    );
};

export default SearchPopperChip;
