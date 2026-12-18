import { isModality, normalizeModalities } from 'components/Search/modalities';
import { SearchCriteria } from 'pages/Study/Study.types';

export const getSearchCriteriaFromURL = (locationURL?: string): SearchCriteria => {
    const newSearchCriteria = new SearchCriteria();
    if (locationURL) {
        const search = new URLSearchParams(locationURL);

        let searchCriteriaObj: any = {}; // have to force this to be any so that we can assign props to the object
        for (const [key, value] of search) {
            if (key === 'pageOfResults' || key === 'pageSize') {
                const parsedValue = parseInt(value);
                if (!isNaN(parsedValue)) searchCriteriaObj[key] = parsedValue;
            } else if (key === 'descOrder' || key === 'showUnique') {
                const parsedValue = value === 'true';
                searchCriteriaObj[key] = parsedValue;
            } else if (key === 'modality') {
                // repeated param. Values the backend would refuse are dropped here
                searchCriteriaObj[key] = normalizeModalities(search.getAll(key).filter(isModality));
            } else if (key in newSearchCriteria) {
                searchCriteriaObj[key] = value;
            }
        }
        return {
            ...newSearchCriteria,
            ...searchCriteriaObj,
        };
    }
    return newSearchCriteria;
};

export const getURLFromSearchCriteria = (searchCriteria: Partial<SearchCriteria>) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(searchCriteria)) {
        if (value === undefined) continue;
        // arrays are repeated params (modality=fMRI&modality=EEG); an empty one is left out
        if (Array.isArray(value)) value.forEach((item) => search.append(key, `${item}`));
        else search.append(key, `${value}`);
    }
    return search.toString();
};

export const addKVPToSearch = (locationURL: string, key: string, value: string) => {
    const search = new URLSearchParams(locationURL);
    search.has(key) ? search.set(key, value) : search.append(key, value);
    return search.toString();
};

export const getNumTotalPages = (totalCount: number | undefined, pageSize: number | undefined) => {
    if (!totalCount || !pageSize) {
        return 0;
    }
    const numTotalPages = Math.trunc(totalCount / pageSize);
    const remainder = totalCount % pageSize;
    return remainder > 0 ? numTotalPages + 1 : numTotalPages;
};

export const getSearchResultRowNumber = (pageOfResults: number, pageSize: number, rowIndexOnPage: number): number => {
    const pageIndex = Math.max(pageOfResults, 1) - 1;
    return pageIndex * pageSize + rowIndexOnPage + 1;
};
