import { ArrowForward } from '@mui/icons-material';
import { Box, Button, Skeleton, Typography } from '@mui/material';
import { useId } from 'react';
import { useNavigate } from 'react-router-dom';
import RecentItemsRowStyles from './RecentItemsRow.styles';

export const RECENT_ITEMS_COUNT = 4;

export type RecentItem = {
    id: string;
    name: string;
    updatedAt: string | null | undefined;
    href: string;
};

const formatUpdatedDate = (updatedAt: string | null | undefined) =>
    new Date(updatedAt || '').toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

const RecentItemsRow = ({
    title,
    items,
    isLoading,
    viewAll,
}: {
    title: string;
    items: RecentItem[];
    isLoading: boolean;
    viewAll?: { label: string; href: string };
}) => {
    const navigate = useNavigate();
    const titleId = useId();

    if (!isLoading && items.length === 0) return null;

    return (
        <Box component="section" aria-labelledby={titleId} aria-busy={isLoading} sx={RecentItemsRowStyles.root}>
            <Box sx={RecentItemsRowStyles.header}>
                <Typography id={titleId} component="h2" sx={RecentItemsRowStyles.title}>
                    {title}
                </Typography>
                {viewAll && (
                    <Button
                        size="small"
                        endIcon={<ArrowForward />}
                        onClick={() => navigate(viewAll.href)}
                        sx={RecentItemsRowStyles.viewAll}
                    >
                        {viewAll.label}
                    </Button>
                )}
            </Box>
            <Box sx={RecentItemsRowStyles.cards}>
                {isLoading
                    ? Array.from({ length: RECENT_ITEMS_COUNT }, (_, index) => (
                          <Skeleton key={index} variant="rectangular" sx={RecentItemsRowStyles.skeletonCard} />
                      ))
                    : items.map((item) => (
                          <Box
                              key={item.id}
                              component="button"
                              type="button"
                              onClick={() => navigate(item.href)}
                              sx={RecentItemsRowStyles.card}
                          >
                              <Typography sx={RecentItemsRowStyles.cardName}>{item.name}</Typography>
                              <Typography sx={RecentItemsRowStyles.cardUpdated}>
                                  Updated {formatUpdatedDate(item.updatedAt)}
                              </Typography>
                          </Box>
                      ))}
            </Box>
        </Box>
    );
};

export default RecentItemsRow;
