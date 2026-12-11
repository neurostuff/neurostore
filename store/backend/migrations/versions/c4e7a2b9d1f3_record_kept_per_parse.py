"""A study_schema record is kept per parse it read

Revision ID: c4e7a2b9d1f3
Revises: a88cb14fb489
Create Date: 2026-12-08

`pipeline_study_results.parse_id` names a stored parse's own parse_id, or the parse a record
read (its `file_inputs` coordinate_parse fingerprint). Results are then one per config,
paper and parse, so a later record from the same config, read from another parse, sits
beside the earlier one instead of replacing it. `pipeline_analysis_results.study_result_id`
ties each analysis payload to the record it is an entry of.
docs/adr/0023-a-record-is-kept-per-parse-it-read.md.
"""

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "c4e7a2b9d1f3"
down_revision = "a88cb14fb489"
branch_labels = None
depends_on = None

PARSE_PIPELINE = "coordinate-parse"
RECORD_SCHEMA_NAME = "neuroimaging-study-extraction"
RUN_UNIQUE_WHERE = "parse_id IS NULL OR parse_id = (result_data ->> 'parse_id')"


def upgrade():
    op.add_column("pipeline_study_results", sa.Column("parse_id", sa.Text(), nullable=True))
    op.execute(
        sa.text(
            """
            UPDATE pipeline_study_results r
               SET parse_id = r.result_data ->> 'parse_id'
              FROM pipeline_configs c JOIN pipelines p ON p.id = c.pipeline_id
             WHERE c.id = r.config_id AND p.name = :parse_pipeline
            """
        ).bindparams(parse_pipeline=PARSE_PIPELINE)
    )
    op.execute(
        sa.text(
            """
            UPDATE pipeline_study_results r
               SET parse_id = jsonb_path_query_first(
                       r.file_inputs,
                       '$[*] ? (@.artifact_kind == "coordinate_parse").fingerprint'
                   ) #>> '{}'
              FROM pipeline_configs c
             WHERE c.id = r.config_id
               AND c.schema ->> 'name' = :record_schema
               AND jsonb_typeof(r.file_inputs) = 'array'
            """
        ).bindparams(record_schema=RECORD_SCHEMA_NAME)
    )
    op.create_index(
        "ix_pipeline_study_results_parse_id", "pipeline_study_results", ["parse_id"]
    )
    op.drop_constraint("uq_psr__config_run_study", "pipeline_study_results", type_="unique")
    op.create_unique_constraint(
        "uq_psr__config_study_parse",
        "pipeline_study_results",
        ["config_id", "base_study_id", "parse_id"],
    )
    op.create_index(
        "uq_psr__config_run_study",
        "pipeline_study_results",
        ["config_id", "run_id", "base_study_id"],
        unique=True,
        # Every row but a record: a record's run is held per parse by the constraint above.
        postgresql_where=sa.text(RUN_UNIQUE_WHERE),
    )

    op.add_column(
        "pipeline_analysis_results", sa.Column("study_result_id", sa.Text(), nullable=True)
    )
    # Until now a config held one record per paper, so (config, paper) names it. A payload
    # whose record stayed on a base study merged away matches none and keeps a null.
    op.execute(
        sa.text(
            """
            UPDATE pipeline_analysis_results a
               SET study_result_id = r.id
              FROM pipeline_study_results r
             WHERE r.config_id = a.config_id
               AND r.base_study_id = a.base_study_id
            """
        )
    )
    op.create_foreign_key(
        "fk_par__study_result",
        "pipeline_analysis_results",
        "pipeline_study_results",
        ["study_result_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_index(
        "ix_pipeline_analysis_results_study_result_id",
        "pipeline_analysis_results",
        ["study_result_id"],
    )
    op.drop_constraint(
        "uq_par__config_study_source_analysis", "pipeline_analysis_results", type_="unique"
    )
    op.create_unique_constraint(
        "uq_par__study_result_source_analysis",
        "pipeline_analysis_results",
        ["study_result_id", "source_table_analysis"],
    )


def downgrade():
    # Fails while a config holds two records of one paper: the old key cannot hold both.
    op.drop_constraint(
        "uq_par__study_result_source_analysis", "pipeline_analysis_results", type_="unique"
    )
    op.create_unique_constraint(
        "uq_par__config_study_source_analysis",
        "pipeline_analysis_results",
        ["config_id", "base_study_id", "source_table_analysis"],
    )
    op.drop_index(
        "ix_pipeline_analysis_results_study_result_id", "pipeline_analysis_results"
    )
    op.drop_constraint("fk_par__study_result", "pipeline_analysis_results", type_="foreignkey")
    op.drop_column("pipeline_analysis_results", "study_result_id")

    op.drop_index("uq_psr__config_run_study", "pipeline_study_results")
    op.drop_constraint("uq_psr__config_study_parse", "pipeline_study_results", type_="unique")
    op.create_unique_constraint(
        "uq_psr__config_run_study",
        "pipeline_study_results",
        ["config_id", "run_id", "base_study_id"],
    )
    op.drop_index("ix_pipeline_study_results_parse_id", "pipeline_study_results")
    op.drop_column("pipeline_study_results", "parse_id")
