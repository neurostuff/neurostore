import { Box, TableCell, TableRow, Typography } from '@mui/material';
import NeurosynthTable from 'components/NeurosynthTable/NeurosynthTable';
import NeurosynthTableStyles from 'components/NeurosynthTable/NeurosynthTable.styles';
import StudiesSearchContainer from 'components/Search/StudiesSearchContainer';
import { getSearchResultRowNumber } from 'components/Search/search.helpers';
import StateHandlerComponent from 'components/StateHandlerComponent/StateHandlerComponent';
import { useNavigate } from 'react-router-dom';
import { DEFAULT_OWNER_NAME } from 'helpers/utils';
import { usePrerenderReady, usePageMetadata } from '../../../seo/hooks';
import useSearchStudies from 'pages/Studies/hooks/useSearchStudies';
import { SearchDataType } from 'pages/Study/Study.types';

const StudiesPage = () => {
    const navigate = useNavigate();
    const {
        studyData,
        isLoading,
        error,
        handleSearch,
        handlePageChange,
        handleRowsPerPageChange,
        pageSize,
        pageOfResults,
        dataType,
    } = useSearchStudies();

    const isPrerenderReady = !isLoading && (!!studyData || !!error);

    usePageMetadata({
        title: 'Base Studies | Neurosynth',
        description:
            'Search curated neuroimaging studies with coordinates, metadata, and provenance for meta-analysis in Neurosynth.',
        canonicalPath: '/base-studies',
    });
    usePrerenderReady(isPrerenderReady);

    const handleStudyRowClick = (baseStudyId: string | undefined) => {
        if (!baseStudyId) return;
        const dataTypeQuery = dataType && dataType !== SearchDataType.ALL ? `?dataType=${dataType}` : '';
        navigate(`/base-studies/${baseStudyId}${dataTypeQuery}`);
    };

    return (
        <StateHandlerComponent isLoading={false} isError={false}>
            <Box sx={{ display: 'flex', marginBottom: '1rem' }}>
                <Typography variant="h4">Studies</Typography>
            </Box>

            <StudiesSearchContainer
                error={error}
                onPageChange={handlePageChange}
                onRowsPerPageChange={handleRowsPerPageChange}
                onSearch={handleSearch}
                totalCount={studyData?.metadata?.total_count}
                pageSize={pageSize}
                pageOfResults={(studyData?.results || []).length === 0 ? 1 : pageOfResults}
                paginationSelectorStyles={{
                    '& .MuiPaginationItem-root.Mui-selected': {
                        backgroundColor: 'primary.main',
                        color: 'primary.contrastText',
                    },
                }}
            >
                <Box sx={{ marginBottom: '1rem' }}>
                    <NeurosynthTable
                        tableConfig={{
                            isLoading: isLoading,
                            loaderColor: 'secondary',
                            noDataDisplay: <Box sx={{ color: 'warning.dark', padding: '1rem' }}>No studies found</Box>,
                        }}
                        headerCells={[
                            {
                                text: '#',
                                key: 'index',
                                styles: { color: 'primary.contrastText', fontWeight: 'bold' },
                            },
                            {
                                text: 'Title',
                                key: 'title',
                                styles: { color: 'primary.contrastText', fontWeight: 'bold' },
                            },
                            {
                                text: 'Authors',
                                key: 'authors',
                                styles: { color: 'primary.contrastText', fontWeight: 'bold' },
                            },
                            {
                                text: 'Publication',
                                key: 'publication',
                                styles: { color: 'primary.contrastText', fontWeight: 'bold' },
                            },
                            {
                                text: 'Owner',
                                key: 'owner',
                                styles: { color: 'primary.contrastText', fontWeight: 'bold' },
                            },
                        ]}
                        rows={(studyData?.results || []).map((studyrow, index) => (
                            <TableRow
                                data-tour={index === 0 ? 'StudiesPage-4' : null}
                                sx={NeurosynthTableStyles.tableRow}
                                key={studyrow.id || index}
                                onClick={() => handleStudyRowClick(studyrow.id)}
                            >
                                <TableCell>{getSearchResultRowNumber(pageOfResults, pageSize, index)}</TableCell>
                                <TableCell>
                                    {studyrow?.name || <Box sx={{ color: 'warning.dark' }}>No name</Box>}
                                </TableCell>
                                <TableCell
                                    sx={{
                                        maxWidth: '300px !important',
                                        overflow: 'hidden !important',
                                        textOverflow: 'ellipsis !important',
                                        whiteSpace: 'nowrap !important',
                                    }}
                                >
                                    {studyrow?.authors || <Box sx={{ color: 'warning.dark' }}>No author(s)</Box>}
                                </TableCell>
                                <TableCell>
                                    {studyrow?.publication || <Box sx={{ color: 'warning.dark' }}>No Publication</Box>}
                                </TableCell>
                                <TableCell>{studyrow?.username || DEFAULT_OWNER_NAME}</TableCell>
                            </TableRow>
                        ))}
                    />
                </Box>
            </StudiesSearchContainer>
        </StateHandlerComponent>
    );
};
export default StudiesPage;
