import { Search } from '@mui/icons-material';
import { Alert, Box, Button, Divider, InputBase, MenuItem, Paper } from '@mui/material';
import { getSearchCriteriaFromURL } from 'components/Search/search.helpers';
import { SearchBy, SearchByMapping } from 'components/Search/search.types';
import { EAnalysisType } from 'hooks/projects/Project.types';
import {
    EMapType,
    SearchCriteria,
    SearchDataType,
    SearchDataTypeEnumToString,
    SortBy,
    Source,
} from 'pages/Study/Study.types';
import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import SearchModalityChip from './SearchModalityChip';
import SearchPopperChip from './SearchPopperChip';
import SearchTextFilterChip from './SearchTextFilterChip';
import StudiesSearchSortButton from './StudiesSearchSortButton';

const searchPlaceholderExamples = [
    'Try: smoking -marijuana',
    'Try: fmri AND pain',
    'Try: emotional pain',
    'Try: adolescents OR children OR infants',
    'Try: "working memory" OR "spatial memory"',
];

const TEXT_FILTERS = [SearchBy.AUTHORS, SearchBy.JOURNAL, SearchBy.DESCRIPTION, SearchBy.TITLE];

const TEXT_FILTER_INPUTS: Record<string, { label: string; placeholder: string }> = {
    [SearchBy.AUTHORS]: { label: 'Filter by author', placeholder: 'e.g. Smith' },
    [SearchBy.JOURNAL]: { label: 'Filter by journal', placeholder: 'e.g. NeuroImage' },
    [SearchBy.DESCRIPTION]: { label: 'Filter by description', placeholder: 'e.g. working memory' },
    [SearchBy.TITLE]: { label: 'Filter by title', placeholder: 'e.g. emotion regulation' },
};

const DATA_TYPE_OPTIONS = [SearchDataType.ALL, SearchDataType.COORDINATE, SearchDataType.IMAGE];

const DEFAULT_SEARCH_STATE: Partial<SearchCriteria> = {
    genericSearchStr: undefined,
    dataType: SearchDataType.ALL,
    source: Source.ALL,
    sortBy: SortBy.RELEVANCE,
    descOrder: true,
    nameSearch: undefined,
    descriptionSearch: undefined,
    journalSearch: undefined,
    authorSearch: undefined,
    IBMAMapType: EMapType.ANY,
    modality: [],
};

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export interface IStudiesSearchHeader {
    onSearch: (searchArgs: Partial<SearchCriteria>) => void;
    searchButtonColor?: string;
    error?: string;
    analysisType?: EAnalysisType;
}

const StudiesSearchHeader: React.FC<IStudiesSearchHeader> = ({ onSearch, searchButtonColor = 'primary', error }) => {
    const [placeholder, setPlaceholder] = useState(searchPlaceholderExamples[0]);
    const location = useLocation();

    const [searchState, setSearchState] = useState<Partial<SearchCriteria>>(DEFAULT_SEARCH_STATE);

    useEffect(() => {
        setPlaceholder(searchPlaceholderExamples[Math.floor(Math.random() * searchPlaceholderExamples.length)]);
    }, []);

    useEffect(() => {
        const searchCriteria = getSearchCriteriaFromURL(location.search);
        setSearchState({
            genericSearchStr: searchCriteria.genericSearchStr,
            dataType: searchCriteria.dataType || SearchDataType.COORDINATE,
            source: searchCriteria.source || Source.ALL,
            sortBy: searchCriteria.sortBy || SortBy.RELEVANCE,
            descOrder: searchCriteria.descOrder,
            nameSearch: searchCriteria.nameSearch,
            descriptionSearch: searchCriteria.descriptionSearch,
            journalSearch: searchCriteria.journalSearch,
            authorSearch: searchCriteria.authorSearch,
            IBMAMapType: searchCriteria.IBMAMapType || EMapType.ANY,
            modality: searchCriteria.modality,
        });
    }, [location.search]);

    // every control except the text input applies immediately; the input applies on submit.
    // onSearch builds a new URL from these args, which also resets the page of results to 1.
    const applyChange = (patch: Partial<SearchCriteria>) => onSearch({ ...searchState, ...patch });

    const handleOnSubmit = (event: React.FormEvent) => {
        event.preventDefault();
        onSearch(searchState);
    };

    return (
        <Box sx={{ margin: '1rem 0' }}>
            <Box component="form" onSubmit={handleOnSubmit}>
                <Box sx={{ display: 'flex', alignItems: 'stretch', width: '100%' }}>
                    <Paper
                        variant="outlined"
                        sx={{
                            flexGrow: 1,
                            display: 'flex',
                            alignItems: 'stretch',
                            padding: '4px',
                            borderRadius: '8px 0 0 8px',
                            borderRight: 0,
                        }}
                    >
                        <InputBase
                            value={searchState.genericSearchStr || ''}
                            onChange={(event) =>
                                setSearchState((prev) => ({ ...prev, genericSearchStr: event.target.value }))
                            }
                            placeholder={placeholder}
                            sx={{ flexGrow: 1, padding: '5px 15px' }}
                        />
                        <Divider orientation="vertical" flexItem sx={{ margin: '4px 0' }} />
                        <StudiesSearchSortButton
                            sortBy={searchState.sortBy as SortBy}
                            descOrder={!!searchState.descOrder}
                            onSelectSort={(sortBy) => applyChange({ sortBy })}
                            onSelectDescOrder={(descOrder) => applyChange({ descOrder })}
                        />
                    </Paper>
                    <Button
                        disableElevation
                        type="submit"
                        variant="contained"
                        startIcon={<Search />}
                        sx={{
                            borderRadius: '0 8px 8px 0',
                            backgroundColor: searchButtonColor,
                            width: '150px',
                            boxShadow: 'none',
                        }}
                    >
                        Search
                    </Button>
                    <Button
                        disableElevation
                        variant="text"
                        onClick={() => onSearch({ ...DEFAULT_SEARCH_STATE })}
                        sx={{ width: '100px', color: searchButtonColor }}
                    >
                        Reset
                    </Button>
                </Box>
                {error && (
                    <Alert severity="error" sx={{ marginTop: '4px' }}>
                        {error}
                    </Alert>
                )}
            </Box>
            <Box sx={{ marginTop: '12px', display: 'flex', alignItems: 'center', flexWrap: 'wrap' }}>
                <SearchPopperChip
                    label={`Contains: ${SearchDataTypeEnumToString[searchState.dataType as SearchDataType]}`}
                >
                    {(close) =>
                        DATA_TYPE_OPTIONS.map((dataType) => (
                            <MenuItem
                                key={dataType}
                                selected={searchState.dataType === dataType}
                                onClick={() => {
                                    close();
                                    applyChange({
                                        dataType,
                                        IBMAMapType: dataType === SearchDataType.COORDINATE ? undefined : EMapType.ANY,
                                    });
                                }}
                            >
                                {SearchDataTypeEnumToString[dataType]}
                            </MenuItem>
                        ))
                    }
                </SearchPopperChip>
                {searchState.dataType === SearchDataType.IMAGE && (
                    <SearchPopperChip label={`Map Type: ${searchState.IBMAMapType}`}>
                        {(close) =>
                            Object.values(EMapType).map((mapType) => (
                                <MenuItem
                                    key={mapType}
                                    selected={searchState.IBMAMapType === mapType}
                                    onClick={() => {
                                        close();
                                        applyChange({ IBMAMapType: mapType });
                                    }}
                                >
                                    {`${mapType} Map`}
                                </MenuItem>
                            ))
                        }
                    </SearchPopperChip>
                )}
                <SearchModalityChip
                    value={searchState.modality ?? []}
                    onApply={(modality) => applyChange({ modality })}
                />
                {TEXT_FILTERS.map((filter) => {
                    const key = SearchByMapping[filter] as
                        'authorSearch' | 'journalSearch' | 'descriptionSearch' | 'nameSearch';
                    return (
                        <SearchTextFilterChip
                            key={filter}
                            field={capitalize(filter)}
                            inputLabel={TEXT_FILTER_INPUTS[filter].label}
                            placeholder={TEXT_FILTER_INPUTS[filter].placeholder}
                            value={searchState[key]}
                            onApply={(value) => applyChange({ [key]: value })}
                            onRemove={() => applyChange({ [key]: undefined })}
                        />
                    );
                })}
            </Box>
        </Box>
    );
};

export default StudiesSearchHeader;
