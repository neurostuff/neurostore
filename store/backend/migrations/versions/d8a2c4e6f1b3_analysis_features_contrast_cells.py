"""analysis_features: the contrast read from the v4 record (kind, baseline type, direction,
held facets); a row per record analysis of an analysis; the v1 contrast sets, key ancestors
and effect kind removed

Revision ID: d8a2c4e6f1b3
Revises: a88cb14fb489

The rows are derived from records, and an old row's contrast key and side facets mean
something else: they, the contrast items of the rows' display and features, and the terms of
the contrast fields are cleared. The new columns are silent until `manage
backfill-analysis-features` writes the rows again from the stored records.

A row is keyed by its analysis and the record analysis it reads (`record_analysis_id`), so
that an analysis its coordinate sets share with several record analyses has a row for each.
An old row has the empty id until the backfill rewrites its paper.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision = "d8a2c4e6f1b3"
down_revision = "a88cb14fb489"
branch_labels = None
depends_on = None

TABLE = "analysis_features"
TEXT = ("contrast_kind", "contrast_baseline_type", "contrast_direction")
DISPLAYS = "analysis_feature_displays"
RECORD_ANALYSIS = "record_analysis_id"
DISPLAY_FK = ["analysis_id", RECORD_ANALYSIS]
HELD = "contrast_held_facets"
GIN_DROPPED = ("contrast_set_ids", "contrast_set_ancestor_ids", "contrast_key_ancestor_ids")
UNMAPPED_DROPPED = "contrast_set_unmapped"


STALE_FEATURES = ("{contrast,key}", "{contrast,set}", "{contrast,kind}",
                  "{contrast,positive,facet}", "{contrast,negative,facet}")


def _keyed_by_record_analysis():
    op.drop_constraint(f"{DISPLAYS}_analysis_id_fkey", DISPLAYS, type_="foreignkey")
    op.drop_constraint(f"{DISPLAYS}_pkey", DISPLAYS, type_="primary")
    op.drop_constraint(f"{TABLE}_pkey", TABLE, type_="primary")
    for table in (TABLE, DISPLAYS):
        op.add_column(
            table, sa.Column(RECORD_ANALYSIS, sa.Text(), nullable=False, server_default="")
        )
        op.alter_column(table, RECORD_ANALYSIS, server_default=None)
    op.create_primary_key(f"{TABLE}_pkey", TABLE, DISPLAY_FK)
    op.create_primary_key(f"{DISPLAYS}_pkey", DISPLAYS, DISPLAY_FK)
    op.create_foreign_key(
        f"{DISPLAYS}_analysis_id_fkey", DISPLAYS, TABLE, DISPLAY_FK, DISPLAY_FK, ondelete="CASCADE"
    )


def _keyed_by_analysis():
    # One row an analysis again: the first record analysis's.
    op.execute(
        f"DELETE FROM {TABLE} a USING {TABLE} b"
        f" WHERE a.analysis_id = b.analysis_id AND a.{RECORD_ANALYSIS} > b.{RECORD_ANALYSIS}"
    )
    op.drop_constraint(f"{DISPLAYS}_analysis_id_fkey", DISPLAYS, type_="foreignkey")
    op.drop_constraint(f"{DISPLAYS}_pkey", DISPLAYS, type_="primary")
    op.drop_constraint(f"{TABLE}_pkey", TABLE, type_="primary")
    op.drop_column(DISPLAYS, RECORD_ANALYSIS)
    op.drop_column(TABLE, RECORD_ANALYSIS)
    op.create_primary_key(f"{TABLE}_pkey", TABLE, ["analysis_id"])
    op.create_primary_key(f"{DISPLAYS}_pkey", DISPLAYS, ["analysis_id"])
    op.create_foreign_key(
        f"{DISPLAYS}_analysis_id_fkey", DISPLAYS, TABLE, ["analysis_id"], ["analysis_id"],
        ondelete="CASCADE",
    )


def upgrade():
    _keyed_by_record_analysis()
    op.execute(
        f"UPDATE {TABLE} SET contrast_key_ids = NULL, contrast_key_unmapped = NULL,"
        " contrast_positive_facets = NULL, contrast_negative_facets = NULL"
    )
    op.execute(
        "UPDATE analysis_feature_displays SET"
        " display = display - 'contrast_key' - 'contrast_set',"
        " features = (features::jsonb"
        + "".join(f" #- '{path}'" for path in STALE_FEATURES)
        + ")::text"
    )
    op.execute("DELETE FROM analysis_terms WHERE field IN ('contrast_key', 'contrast_set')")
    op.drop_index(f"ix_{TABLE}_effect_kind", table_name=TABLE)
    op.drop_column(TABLE, "effect_kind")
    for column in GIN_DROPPED:
        op.drop_index(f"ix_{TABLE}__{column}", table_name=TABLE)
        op.drop_column(TABLE, column)
    op.drop_index(f"ix_{TABLE}_{UNMAPPED_DROPPED}", table_name=TABLE)
    op.drop_column(TABLE, UNMAPPED_DROPPED)
    for column in TEXT:
        op.add_column(TABLE, sa.Column(column, sa.Text(), nullable=True))
        op.create_index(op.f(f"ix_{TABLE}_{column}"), TABLE, [column])
    op.add_column(TABLE, sa.Column(HELD, postgresql.ARRAY(sa.Text()), nullable=True))
    op.create_index(f"ix_{TABLE}__{HELD}", TABLE, [HELD], postgresql_using="gin")


def downgrade():
    _keyed_by_analysis()
    op.drop_index(f"ix_{TABLE}__{HELD}", table_name=TABLE)
    op.drop_column(TABLE, HELD)
    for column in TEXT:
        op.drop_index(op.f(f"ix_{TABLE}_{column}"), table_name=TABLE)
        op.drop_column(TABLE, column)
    op.add_column(TABLE, sa.Column(UNMAPPED_DROPPED, sa.Boolean(), nullable=True))
    op.create_index(op.f(f"ix_{TABLE}_{UNMAPPED_DROPPED}"), TABLE, [UNMAPPED_DROPPED])
    for column in GIN_DROPPED:
        op.add_column(TABLE, sa.Column(column, postgresql.ARRAY(sa.Text()), nullable=True))
        op.create_index(f"ix_{TABLE}__{column}", TABLE, [column], postgresql_using="gin")
    op.add_column(TABLE, sa.Column("effect_kind", sa.Text(), nullable=True))
    op.create_index(f"ix_{TABLE}_effect_kind", TABLE, ["effect_kind"])
