"""index snapshot and result foreign keys

Revision ID: c2f7fa025f0b
Revises: b7c4e2a9d1f3
Create Date: 2026-12-15 00:00:00.000000
"""

from alembic import op


# revision identifiers, used by Alembic.
revision = "c2f7fa025f0b"
down_revision = "b7c4e2a9d1f3"
branch_labels = None
depends_on = None


INDEXES = (
    ("ix_studysets_neurostore_id", "studysets", "neurostore_id"),
    ("ix_annotations_neurostore_id", "annotations", "neurostore_id"),
    ("ix_meta_analyses_project_id", "meta_analyses", "project_id"),
    ("ix_meta_analysis_results_meta_analysis_id", "meta_analysis_results", "meta_analysis_id"),
    ("ix_neurovault_files_collection_id", "neurovault_files", "collection_id"),
)


def upgrade():
    for name, table, column in INDEXES:
        op.create_index(name, table, [column], unique=False, if_not_exists=True)


def downgrade():
    for name, table, _column in INDEXES:
        op.drop_index(name, table_name=table, if_exists=True)
