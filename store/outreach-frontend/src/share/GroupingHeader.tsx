import { Stack, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import KeyboardDoubleArrowRightIcon from '@mui/icons-material/KeyboardDoubleArrowRight';
import SwapVertIcon from '@mui/icons-material/SwapVert';
import type { Group } from './grouping';
import type { RowListProps } from './rowList';
import { TooltipIconButton } from './TooltipIconButton';

/** The line above two or more maps that share a list: they are the system's recommendation of
 * what belongs together. Its arrow moves them all at once, and in an analysis the unlink
 * button after it takes them all off. */
export function GroupingHeader({ group, shared }: { group: Group; shared: RowListProps }) {
    const { from, disabled, onMenu, onUnassign } = shared;
    return (
        <Stack direction="row" alignItems="center" spacing={0.5} sx={{ pl: 0.5, minHeight: 34 }}>
            <Typography variant="caption" color="text.secondary" sx={{ flexGrow: 1 }}>
                Autogrouped
            </Typography>
            <TooltipIconButton
                title={from === null ? 'Assign this grouping' : 'Move this grouping'}
                popup
                disabled={disabled}
                onClick={(event) => onMenu(event, group, from, false)}
            >
                {from === null ? <KeyboardDoubleArrowRightIcon /> : <SwapVertIcon fontSize="small" />}
            </TooltipIconButton>
            {from !== null && (
                <TooltipIconButton
                    title="Unassign grouping from analysis"
                    label="Unassign this grouping"
                    disabled={disabled}
                    onClick={() => onUnassign(group, from)}
                >
                    <CloseIcon fontSize="small" color="error" />
                </TooltipIconButton>
            )}
        </Stack>
    );
}
