import { IconButton, Tooltip } from '@mui/material';
import type { MouseEventHandler, ReactNode } from 'react';

/** A square icon button with a tooltip. The span lets the tooltip show while the button is
 * disabled. */
export function TooltipIconButton({
    title,
    label = title,
    disabled,
    popup,
    onClick,
    children,
}: {
    title: string;
    /** The accessible name, when it differs from the tooltip. */
    label?: string;
    disabled?: boolean;
    /** The button opens a menu. */
    popup?: boolean;
    onClick: MouseEventHandler<HTMLButtonElement>;
    children: ReactNode;
}) {
    return (
        <Tooltip title={title}>
            <span style={{ flexShrink: 0 }}>
                <IconButton
                    aria-label={label}
                    aria-haspopup={popup ? 'menu' : undefined}
                    disabled={disabled}
                    onClick={onClick}
                    sx={{ width: 34, height: 34 }}
                >
                    {children}
                </IconButton>
            </span>
        </Tooltip>
    );
}
