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
    /** The agent harness that pushed, as the tool declared it (schema 2). */
    agent?: string | null;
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

/** Parts of a project that a tool will replace on its next push (provenance.managed). */
export type ManagedPart = 'curation' | 'studyset' | 'annotation';

export interface IProjectManaged {
    by: string;
    parts: ManagedPart[];
    /** "edits": the tool keeps a person's edits on its next push, so there is no lock and edits are recorded. */
    keeps?: 'edits';
}

export interface ISynthesizerQuote {
    criterion: string | null;
    quote: string;
}

export interface ISynthesizerDecision {
    pmid: string;
    title?: string | null;
    year?: number | null;
    journal?: string | null;
    decision: 'include' | 'exclude' | 'uncertain' | string;
    failed: string[];
    unclear: string[];
    reason?: string | null;
    quotes: ISynthesizerQuote[];
}

export interface ISynthesizerSelection {
    pmid: string;
    analysis: string;
    /** The review's own id for the analysis, and NeuroStore's (what an annotation note and a decision edit name). */
    local_analysis_id?: string;
    analysis_id?: string | null;
    target: string;
    selected: boolean;
    failed: string[];
    reason?: string | null;
    quotes: ISynthesizerQuote[];
}

export interface ISynthesizerExclusionRow {
    criterion: string | null;
    excluded: number;
    only_reason: number;
}

/**
 * The judges' decisions, written by Synthesizer when it pushes a review: what the Review tab
 * shows. Read-only here; the next push replaces it.
 */
export interface ISynthesizerReview {
    schema: number;
    objective?: string | null;
    search: { source: string; query?: string | null; date_from?: string | null; date_to?: string | null };
    criteria: {
        abstract: Record<string, string>;
        fulltext: Record<string, string>;
        selection_global: Record<string, string>;
        selection_targets: Record<string, Record<string, string>>;
    };
    targets: { name: string; description: string }[];
    funnel: Record<string, number>;
    stages: Record<
        'abstract' | 'fulltext',
        { exclusions: ISynthesizerExclusionRow[]; decisions: ISynthesizerDecision[] }
    >;
    studies: Record<string, string | null>;
    selections: ISynthesizerSelection[];
}

export interface IProvenance {
    type?: EAnalysisType;
    curationMetadata: ICurationMetadata;
    extractionMetadata: IExtractionMetadata;
    metaAnalysisMetadata: IMetaAnalysisMetadata;
    origin?: IProjectOrigin;
    managed?: IProjectManaged;
    synthesizerReview?: ISynthesizerReview;
}
