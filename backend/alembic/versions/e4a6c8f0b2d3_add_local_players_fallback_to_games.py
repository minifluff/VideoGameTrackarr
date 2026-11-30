"""add local_players_fallback to games

Revision ID: e4a6c8f0b2d3
Revises: d1f3b5c7e9a2
Create Date: 2026-10-28 01:00:00.000000

Fork deviation from upstream e4a6c8f0b2d3: the columns go through batch_alter_table like
the fork's other migrations.
"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = 'e4a6c8f0b2d3'
down_revision: str | None = 'd1f3b5c7e9a2'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table('games') as batch_op:
        batch_op.add_column(sa.Column('local_players_fallback', sa.Integer(), nullable=True))
        batch_op.add_column(
            sa.Column(
                'local_players_fallback_source',
                sa.String(length=20),
                nullable=True,
                comment='Where local_players_fallback came from: pcgamingwiki or steam',
            ),
        )


def downgrade() -> None:
    with op.batch_alter_table('games') as batch_op:
        batch_op.drop_column('local_players_fallback_source')
        batch_op.drop_column('local_players_fallback')
