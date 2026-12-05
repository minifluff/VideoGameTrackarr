"""add purchased_from, product_code and location to library_items

Revision ID: c0pyf13lds001
Revises: 551e02041919
Create Date: 2026-12-05

A copy's Purchased from / Product code / Location (upstream 2.21.0, commit
2c5c3a6, revision b3d7f1a9c5e2); the fork keeps its own revision id and chains
off the current fork head.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = 'c0pyf13lds001'
down_revision: str | None = '551e02041919'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # All nullable with no backfill — NULL means not set.
    with op.batch_alter_table('library_items') as batch_op:
        batch_op.add_column(
            sa.Column(
                'purchased_from',
                sa.String(length=100),
                nullable=True,
                comment="Where this copy was bought (e.g. Humble Bundle) — separate from digital_storefront",
            )
        )
        batch_op.add_column(
            sa.Column(
                'product_code',
                sa.String(length=64),
                nullable=True,
                comment="The copy's product or serial code, e.g. BLES-01234",
            )
        )
        batch_op.add_column(
            sa.Column(
                'location',
                sa.String(length=255),
                nullable=True,
                comment="Where the copy is kept, e.g. Shelf B",
            )
        )


def downgrade() -> None:
    with op.batch_alter_table('library_items') as batch_op:
        batch_op.drop_column('location')
        batch_op.drop_column('product_code')
        batch_op.drop_column('purchased_from')
