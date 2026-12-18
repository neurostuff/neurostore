import { ArrowForward } from '@mui/icons-material';
import { Box, Button, Skeleton, Typography } from '@mui/material';
import { ReactNode, useId } from 'react';
import { useNavigate } from 'react-router-dom';
import { RECENT_ITEMS_COUNT } from '../PersonalHub.consts';
import RecentItemsRowStyles from './RecentItemsRow.styles';

export type RecentItem = {
    id: string;
    name: string;
    updatedAt: string | null | undefined;
    href: string;
    details?: ReactNode;
    // Under the card's button, for links of its own: a link can't sit inside a button.
    footer?: ReactNode;
};

const UpdatedDate = ({ updatedAt }: { updatedAt: string | null | undefined }) => {
    const date = new Date(updatedAt || '');
    if (Number.isNaN(date.getTime())) return null;

    return (
        <Typography sx={RecentItemsRowStyles.cardUpdated}>
            Updated {date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
        </Typography>
    );
};

const RecentItemsRow = ({
    title,
    items,
    isLoading,
    isError,
    errorMessage,
    onRetry,
    viewAll,
}: {
    title: string;
    items: RecentItem[];
    isLoading: boolean;
    isError: boolean;
    errorMessage: string;
    onRetry: () => void;
    viewAll?: { label: string; href: string };
}) => {
    const navigate = useNavigate();
    const titleId = useId();

    if (!isLoading && !isError && items.length === 0) return null;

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
            {isError ? (
                <Box sx={RecentItemsRowStyles.error}>
                    <Typography sx={RecentItemsRowStyles.errorMessage}>{errorMessage}</Typography>
                    <Button size="small" variant="outlined" onClick={onRetry}>
                        Retry
                    </Button>
                </Box>
            ) : (
                <Box sx={RecentItemsRowStyles.cards}>
                    {isLoading
                        ? Array.from({ length: RECENT_ITEMS_COUNT }, (_, index) => (
                              <Skeleton key={index} variant="rectangular" sx={RecentItemsRowStyles.skeletonCard} />
                          ))
                        : items.map((item) => (
                              <Box key={item.id} sx={RecentItemsRowStyles.card}>
                                  <Box
                                      component="button"
                                      type="button"
                                      onClick={() => navigate(item.href)}
                                      sx={[
                                          RecentItemsRowStyles.cardButton,
                                          !!item.footer && RecentItemsRowStyles.cardButtonAboveFooter,
                                      ]}
                                  >
                                      <Typography sx={RecentItemsRowStyles.cardName}>{item.name}</Typography>
                                      <UpdatedDate updatedAt={item.updatedAt} />
                                      {item.details}
                                  </Box>
                                  {item.footer && <Box sx={RecentItemsRowStyles.cardFooter}>{item.footer}</Box>}
                              </Box>
                          ))}
                </Box>
            )}
        </Box>
    );
};

export default RecentItemsRow;
