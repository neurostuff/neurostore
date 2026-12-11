import { Project, ProjectReturn } from 'neurosynth-compose-typescript-sdk';
import { ICurationMetadata } from 'pages/Curation/Curation.types';
import { IExtractionMetadata } from 'pages/Extraction/Extraction.types';
import { IMetaAnalysisMetadata } from 'pages/MetaAnalysis/MetaAnalysis.types';

// define this interface to overwrite provenance type
export interface INeurosynthProjectReturn extends Omit<ProjectReturn, 'provenance'> {
    provenance: IProvenance;
}

// define this interface to overwrite provenance type
export interface INeurosynthProject extends Omit<Project, 'provenance'> {
    provenance: IProvenance;
}

export enum EAnalysisType {
    CBMA = 'CBMA',
    IBMA = 'IBMA',
}

/**
 * Set on a project that was not made in this app: the tool that pushed it writes this block
 * and nothing here changes it. Synthesizer (github.com/neurostuff/synthesizer) is the one
 * source so far: an AI agent runs the review on the user's machine and pushes the result.
 */
export interface IProjectOrigin {
    schema?: number;
    source: string;
    review?: string;
    package?: { commit?: string | null; sha256?: string | null };
    protocol?: {
        version?: number | null;
        amendments?: number | null;
        sha256?: string | null;
        registered_at?: string | null;
    };
    judges?: { harness?: string | null; model?: string | null };
    route?: { search?: string; records?: boolean; combined?: boolean };
    counts?: Record<string, number>;
    pushed_at?: string;
    maps?: string;
}

export interface IProvenance {
    type?: EAnalysisType;
    curationMetadata: ICurationMetadata;
    extractionMetadata: IExtractionMetadata;
    metaAnalysisMetadata: IMetaAnalysisMetadata;
    origin?: IProjectOrigin;
}
