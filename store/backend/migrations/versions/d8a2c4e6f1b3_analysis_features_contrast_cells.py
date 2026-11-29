"""analysis_features: the contrast read from the v4 record (kind, measure, baseline type,
direction, shared facets); the v1 contrast sets, key ancestors and effect kind removed

Revision ID: d8a2c4e6f1b3
Revises: a88cb14fb489

The rows are derived from records, and an old row's contrast key and side facets mean
something else: they, the contrast items of the rows' display and features, and the terms of
the contrast fields are cleared. The new columns are silent until `manage
backfill-analysis-features` writes the rows again from the stored records.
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
TEXT = ("contrast_kind", "contrast_measure", "contrast_baseline_type", "contrast_direction")
SHARED = "contrast_shared_facets"
GIN_DROPPED = ("contrast_set_ids", "contrast_set_ancestor_ids", "contrast_key_ancestor_ids")
UNMAPPED_DROPPED = "contrast_set_unmapped"


STALE_FEATURES = ("{contrast,key}", "{contrast,set}", "{contrast,kind}",
                  "{contrast,positive,facet}", "{contrast,negative,facet}")


def upgrade():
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
    op.add_column(TABLE, sa.Column(SHARED, postgresql.ARRAY(sa.Text()), nullable=True))
    op.create_index(f"ix_{TABLE}__{SHARED}", TABLE, [SHARED], postgresql_using="gin")


def downgrade():
    op.drop_index(f"ix_{TABLE}__{SHARED}", table_name=TABLE)
    op.drop_column(TABLE, SHARED)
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
