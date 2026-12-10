"""add condition to library_items

Revision ID: c0nd1710n0001
Revises: c45etype00001
Create Date: 2026-12-05

Upstream 2.21.0 (commit 19a867d, revisions d2a6c8e4f0b7 + b4d6f8a0c2e7) added the
column with seven values and then added Poor when the scale was shared with
hardware; the fork adds the column directly with the final shared eight-value
scale, so only the hardware half of b4d6f8a0c2e7 needs its own migration (next).
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = 'c0nd1710n0001'
down_revision: str | None = 'c45etype00001'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_CONDITION_ENUM = sa.Enum(
    'sealed',
    'mint',
    'like_new',
    'very_good',
    'good',
    'fair',
    'poor',
    'damaged',
    name='copycondition',
    native_enum=False,
    create_constraint=True,
)


def upgrade() -> None:
    # A failed earlier run can leave Alembic's batch scratch copy behind; the rebuild
    # below would stop at "table _alembic_tmp_library_items already exists" (the same
    # recovery upstream 2.24.5's 6cce937 added to its condition migration).
    op.execute("DROP TABLE IF EXISTS _alembic_tmp_library_items")
    # Nullable with no backfill: NULL means not set.
    with op.batch_alter_table('library_items') as batch_op:
        batch_op.add_column(
            sa.Column(
                'condition',
                _CONDITION_ENUM,
                nullable=True,
                comment="Only meaningful when format=physical — NULL means not set",
            )
        )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS _alembic_tmp_library_items")
    with op.batch_alter_table('library_items') as batch_op:
        # The column's CHECK goes first, or the rebuilt table would still name the column.
        for check in sa.inspect(op.get_bind()).get_check_constraints('library_items'):
            if check['name'] and 'condition IN' in check['sqltext']:
                batch_op.drop_constraint(op.f(check['name']), type_='check')
        batch_op.drop_column('condition')
