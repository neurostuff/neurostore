import { Box, Skeleton, Typography } from '@mui/material';
import useGetPoints from 'hooks/analyses/useGetPoints';
import useGetDebouncedBaseStudiesFlat from 'hooks/studies/useGetDebouncedBaseStudiesFlat';

const Stat = ({ count, label, isLoading }: { count: number | undefined; label: string; isLoading: boolean }) => (
    <Box>
        {isLoading ? (
            <Skeleton animation="pulse" width={90} height={31} sx={{ backgroundColor: 'rgba(255,255,255,0.2)' }} />
        ) : (
            <Typography sx={{ color: 'primary.contrastText', fontSize: '1.4rem', fontWeight: 700, lineHeight: 1.1 }}>
                {(count || 0).toLocaleString()}
            </Typography>
        )}
        <Typography
            sx={{
                color: 'rgba(255,255,255,0.6)',
                fontSize: '0.68rem',
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
            }}
        >
            {label}
        </Typography>
    </Box>
);

const NeurosynthActivitySummary = () => {
    const { data: studies, isLoading: getStudiesIsLoading } = useGetDebouncedBaseStudiesFlat({});
    const { data: points, isLoading: getPointsIsLoading } = useGetPoints();

    return (
        <Box sx={{ display: 'flex', gap: '2.25rem', flexWrap: 'wrap' }}>
            <Stat count={studies?.metadata?.total_count} label="studies" isLoading={getStudiesIsLoading} />
            <Stat count={points?.metadata?.total_count} label="coordinates" isLoading={getPointsIsLoading} />
        </Box>
    );
};

export default NeurosynthActivitySummary;
