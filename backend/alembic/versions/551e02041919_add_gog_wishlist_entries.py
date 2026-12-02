"""add GOG wishlist entries

Revision ID: 551e02041919
Revises: d2f6a8c4e1b9
Create Date: 2026-12-01

GOG Sync's wishlist rows, mirroring steam_wishlist_entries: one row per product on the
connected GOG account's wishlist, with its IGDB match and the user's ignore choice.
Ported from upstream 2.15.0 (commit 40210c6, revision a8c0e2f4b6d9); the fork keeps its
own revision id and chains off the current fork head.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = '551e02041919'
down_revision: str | None = 'd2f6a8c4e1b9'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        'gog_wishlist_entries',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('gog_product_id', sa.Integer(), nullable=False),
        sa.Column('gog_name', sa.String(length=255), nullable=False),
        sa.Column('game_id', sa.Integer(), nullable=True),
        sa.Column('dismissed', sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column(
            'created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False
        ),
        sa.Column(
            'updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False
        ),
        sa.ForeignKeyConstraint(['game_id'], ['games.id'], name=op.f('fk_gog_wishlist_entries_game_id_games')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_gog_wishlist_entries')),
    )
    op.create_index(op.f('ix_gog_wishlist_entries_game_id'), 'gog_wishlist_entries', ['game_id'], unique=False)
    op.create_index(
        op.f('ix_gog_wishlist_entries_gog_product_id'), 'gog_wishlist_entries', ['gog_product_id'], unique=True
    )


def downgrade() -> None:
    op.drop_index(op.f('ix_gog_wishlist_entries_gog_product_id'), table_name='gog_wishlist_entries')
    op.drop_index(op.f('ix_gog_wishlist_entries_game_id'), table_name='gog_wishlist_entries')
    op.drop_table('gog_wishlist_entries')
