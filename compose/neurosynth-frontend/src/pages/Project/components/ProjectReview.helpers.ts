export const TRANSITION_BG = {
    transition: 'background-color 160ms cubic-bezier(0.22, 1, 0.36, 1)',
    '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
};

export const SURFACE_SX = {
    backgroundColor: 'background.paper',
    border: '1px solid',
    borderColor: 'divider',
    borderRadius: 2,
};

export const formatCount = (n: number) => n.toLocaleString();

export const matches = (query: string, ...fields: (string | null | undefined)[]) =>
    !query || fields.some((f) => f?.toLowerCase().includes(query.toLowerCase()));
