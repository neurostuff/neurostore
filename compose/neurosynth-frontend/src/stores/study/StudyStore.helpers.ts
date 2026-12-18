import { IMetadataRowModel } from 'components/EditMetadata/EditMetadata.types';
import { sortByOrder } from 'helpers/utils';
import {
    AnalysisRequest,
    AnalysisReturn,
    ConditionRequest,
    ConditionReturn,
    PointRequest,
    PointReturn,
    PointValue,
    StudyReturn,
} from 'neurostore-typescript-sdk';
import { v4 as uuid } from 'uuid';

export interface MapOrSpaceType {
    value: string;
    label: string;
}

export const DefaultMapTypes: {
    [key: string]: MapOrSpaceType;
} = {
    T: {
        value: 'T',
        label: 'T Map',
    },
    Z: {
        value: 'Z',
        label: 'Z Map',
    },
    F: {
        value: 'F',
        label: 'F Map',
    },
    X2: {
        value: 'X2',
        label: 'Chi Squared Map',
    },
    P: {
        value: 'P',
        label: 'P Map (given null hypothesis)',
    },
    IP: {
        value: 'IP',
        label: '1-P Map ("inverted" probability)',
    },
    M: {
        value: 'M',
        label: 'Multivariate-Beta Map',
    },
    U: {
        value: 'U',
        label: 'Univariate-Beta Map',
    },
    R: {
        value: 'R',
        label: 'ROI/Mask',
    },
    Pa: {
        value: 'Pa',
        label: 'Parcellation',
    },
    A: {
        value: 'A',
        label: 'Anatomical',
    },
    V: {
        value: 'V',
        label: 'Variance',
    },
    OTHER: {
        value: 'OTHER',
        label: 'Other',
    },
};

export const DefaultSpaceTypes: {
    [key: string]: MapOrSpaceType;
} = {
    MNI: {
        value: 'MNI',
        label: 'MNI',
    },
    TAL: {
        value: 'TAL',
        label: 'Talairach',
    },
    OTHER: {
        value: 'OTHER',
        label: 'Other',
    },
};

export interface IStorePoint extends Omit<PointReturn, 'space' | 'kind' | 'entities' | 'value'> {
    value: number | undefined | null;
    isNew: boolean;
}

export interface IStoreAnalysis extends Omit<AnalysisReturn, 'conditions' | 'points'> {
    isNew: boolean;
    conditions: IStoreCondition[];
    points: IStorePoint[];
    pointSpace: MapOrSpaceType | undefined;
    pointStatistic: MapOrSpaceType | undefined;
}

export interface IStoreCondition extends ConditionReturn {
    isNew: boolean;
}

export interface IStoreStudy extends Omit<StudyReturn, 'metadata' | 'analyses'> {
    metadata: IMetadataRowModel[];
    analyses: IStoreAnalysis[];
}

export type StudyDetails = Pick<
    StudyReturn,
    'id' | 'name' | 'description' | 'publication' | 'authors' | 'doi' | 'pmid' | 'pmcid' | 'year'
>;

export type IStudyVersion = Pick<StudyReturn, 'user' | 'id'>;

export const studyPointsToStorePoints = (
    points: PointReturn[],
    initPointIfEmpty: boolean
): {
    analysisSpace: MapOrSpaceType | undefined;
    analysisMap: MapOrSpaceType | undefined;
    points: IStorePoint[];
} => {
    let analysisSpace: MapOrSpaceType | undefined;
    let analysisMap: MapOrSpaceType | undefined;

    let storePoints: IStorePoint[] = [];
    if (points.length === 0 && initPointIfEmpty) {
        storePoints = [
            {
                cluster_size: undefined,
                id: uuid(),
                isNew: true,
                value: undefined,
                subpeak: undefined,
                x: undefined,
                y: undefined,
                z: undefined,
                deactivation: undefined,
            },
        ];
    } else {
        storePoints = ((points || []) as Array<PointReturn>).map(
            ({ space, subpeak, cluster_size, values, deactivation, ...args }) => {
                const typedValues = values as Array<PointValue> | undefined;
                if (!analysisSpace && !!space) {
                    analysisSpace = DefaultSpaceTypes[space] ? DefaultSpaceTypes[space] : DefaultSpaceTypes.OTHER;
                }
                if (!analysisMap && typedValues && typedValues.length > 0 && typedValues[0].kind) {
                    const kind = typedValues[0].kind || '';
                    analysisMap = DefaultMapTypes[kind] ? DefaultMapTypes[kind] : DefaultMapTypes.OTHER;
                }

                let value = undefined;
                if (typedValues && typedValues.length > 0 && typedValues[0].value) {
                    value = typedValues[0].value;
                }

                // for all FE point properties, we should default to undefined instead of null
                return {
                    ...args,
                    deactivation: deactivation ?? undefined,
                    subpeak: subpeak ?? undefined,
                    cluster_size: cluster_size ?? undefined,
                    value: value,
                    x: (args.coordinates || [])[0],
                    y: (args.coordinates || [])[1],
                    z: (args.coordinates || [])[2],
                    isNew: false,
                };
            }
        );
        storePoints = sortByOrder(storePoints);
    }

    return {
        points: storePoints,
        analysisMap,
        analysisSpace,
    };
};

export const studyAnalysesToStoreAnalyses = (
    analyses?: AnalysisReturn[],
    initPointIfEmpty: boolean = false
): IStoreAnalysis[] => {
    const studyAnalyses: IStoreAnalysis[] = (analyses || []).map((analysis) => {
        const { entities, ...analysisProps } = analysis;
        const parsedAnalysis = {
            ...analysisProps,
        };

        const parsedConditions: IStoreCondition[] = ((parsedAnalysis.conditions || []) as ConditionReturn[]).map(
            (condition) => ({
                ...condition,
                isNew: false,
            })
        );

        const { analysisMap, analysisSpace, points } = studyPointsToStorePoints(
            (analysis.points || []) as PointReturn[],
            initPointIfEmpty
        );

        return {
            ...parsedAnalysis,
            pointSpace: analysisSpace,
            pointStatistic: analysisMap,
            conditions: parsedConditions,
            points: points,
            isNew: false,
        };
    });

    return sortByOrder(studyAnalyses);
};

export const sentAnalysisOrder = (position: number) => position + 1;

export const storeAnalysesToStudyAnalyses = (analyses?: IStoreAnalysis[]): AnalysisRequest[] => {
    // the backend API complains when we give an analysis ID that does not exist.
    // we therefore need to scrub the id from the analysis if it was newly created by us.
    // we also need to remove the readonly attributes and any attributes we added
    const updatedAnalyses: AnalysisRequest[] = (analyses || []).map(
        ({ isNew, conditions, points, pointSpace, pointStatistic, ...analysisArgs }, index) => {
            const scrubbedConditions: ConditionRequest[] = conditions.map(({ isNew, ...args }) => ({
                name: args.name,
                description: args.description,
                id: isNew ? undefined : args.id, // if the condition was created by us in the FE, make undefined so the BE gives it an ID
            }));

            let studyPoints: PointRequest[] = [];
            // if we only have points that are all unset, then we discard them
            // technically this should only ever be one point as multiple points will be handled by the validation guard
            if (points.every(pointIsUnset)) {
                studyPoints = [];
            } else {
                studyPoints = points.map(({ isNew, value, ...pointArgs }, index) => ({
                    analysis: pointArgs.analysis,
                    id: isNew ? undefined : pointArgs.id, // if the point was created by us in the FE, make undefined so the BE gives it an ID
                    image: pointArgs.image,
                    order: index,
                    space: pointSpace?.value ?? (isNew ? null : undefined),
                    subpeak: pointArgs.subpeak ?? (isNew ? null : undefined),
                    x: pointArgs.x ?? undefined,
                    y: pointArgs.y ?? undefined,
                    z: pointArgs.z ?? undefined,
                    values: [
                        {
                            value: value ?? (isNew ? null : undefined),
                            kind: pointStatistic?.value ?? (isNew ? null : undefined),
                        },
                    ],
                    cluster_size: pointArgs.cluster_size ?? (isNew ? null : undefined),
                    deactivation: pointArgs.deactivation ?? (isNew ? null : undefined),
                }));
            }

            return {
                name: analysisArgs.name,
                images: analysisArgs.images,
                description: analysisArgs.description,
                study: analysisArgs.study,
                weights: analysisArgs.weights,
                conditions: scrubbedConditions,
                points: studyPoints,
                id: isNew ? undefined : analysisArgs.id,
                order: sentAnalysisOrder(index),
            };
        }
    );

    return updatedAnalyses;
};

export const getEmptyStudy = (): IStoreStudy => {
    return {
        id: undefined,
        base_study: undefined,
        name: undefined,
        description: undefined,
        doi: undefined,
        pmid: undefined,
        pmcid: undefined,
        authors: undefined,
        year: undefined,
        publication: undefined,
        public: undefined,
        metadata: [],
        analyses: [],
        studysets: [],
        user: undefined,
        username: undefined,
        source: undefined,
        source_id: undefined,
        source_updated_at: undefined,
        created_at: undefined,
        updated_at: undefined,
    };
};

/** Point warnings that the coordinates table reports while it holds unsaved rows. */
export type PointWarnings = {
    hasEmptyPoints: boolean;
    hasNonMNICoordinates: boolean;
    hasInvalidEntries: boolean;
};

export const isCoordinateMNI = (x: number, y: number, z: number) => {
    const dims = {
        xMax: 90,
        xMin: -90,
        yMax: 90,
        yMin: -126,
        zMax: 108,
        zMin: -72,
    };

    return x <= dims.xMax && x >= dims.xMin && y <= dims.yMax && y >= dims.yMin && z <= dims.zMax && z >= dims.zMin;
};

/** Blanks are not non-numeric. Booleans and text that does not parse to a finite number are. */
const isNonNumericValue = (value: unknown) => {
    if (value === undefined || value === null) return false;
    if (typeof value === 'number') return !Number.isFinite(value);
    if (typeof value !== 'string') return true;
    const text = value.trim();
    return text !== '' && !Number.isFinite(Number(text));
};

const coordinateFields = ['x', 'y', 'z'] as const;
const numericPointFields = [...coordinateFields, 'value', 'cluster_size'] as const;

export const pointHasNonNumericValue = (point: Partial<IStorePoint>) =>
    numericPointFields.some((field) => isNonNumericValue(point[field]));

const booleanPointFields = ['subpeak', 'deactivation'] as const;

/** A value its column cannot hold: text in a number column, or a non-boolean in a checkbox column. Blanks are not invalid. */
export const pointHasInvalidEntry = (point: Partial<IStorePoint>) =>
    pointHasNonNumericValue(point) ||
    booleanPointFields.some((field) => {
        const value = point[field] as unknown;
        return value !== undefined && value !== null && typeof value !== 'boolean';
    });

export const pointIsUnset = (point: Partial<IStorePoint>) =>
    point.x === undefined &&
    point.y === undefined &&
    point.z === undefined &&
    point.value === undefined &&
    point.subpeak === undefined &&
    point.cluster_size === undefined &&
    point.deactivation === undefined;

export const pointIsMissingCoordinate = (point: Partial<IStorePoint>) =>
    point.x === undefined || point.y === undefined || point.z === undefined;

/** Every point has x, y, and z. An empty list does not. */
export const allPointsHaveCoordinates = (points: Partial<IStorePoint>[]) =>
    points.length > 0 && points.every((point) => !pointIsMissingCoordinate(point));

/** Empty coordinates count as 0. Non-numeric coordinates get the invalid entries warning instead. */
export const pointIsOutOfBounds = (point: { x?: unknown; y?: unknown; z?: unknown }) =>
    !coordinateFields.some((field) => isNonNumericValue(point[field])) &&
    !isCoordinateMNI(Number(point.x || 0), Number(point.y || 0), Number(point.z || 0));

export const getPointWarnings = (points: IStorePoint[]): PointWarnings => ({
    hasEmptyPoints: points.some(pointIsMissingCoordinate),
    hasNonMNICoordinates: points.some(pointIsOutOfBounds),
    hasInvalidEntries: points.some(pointHasInvalidEntry),
});
