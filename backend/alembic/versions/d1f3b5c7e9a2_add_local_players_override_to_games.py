"""add local_players_override to games

Revision ID: d1f3b5c7e9a2
Revises: c5e7a9b1d3f4
Create Date: 2026-10-27 23:00:00.000000

Fork deviation from upstream d1f3b5c7e9a2: re-chained off the Epic migration c5e7a9b1d3f4
(upstream revised a8c0e2f4b6d9), and the column goes through batch_alter_table like the
fork's other migrations.
"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = 'd1f3b5c7e9a2'
down_revision: str | None = 'c5e7a9b1d3f4'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table('games') as batch_op:
        batch_op.add_column(sa.Column('local_players_override', sa.Integer(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('games') as batch_op:
        batch_op.drop_column('local_players_override')
