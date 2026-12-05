"""replace library_items.steelbook with case_type

Revision ID: c45etype00001
Revises: c0pyf13lds001
Create Date: 2026-12-05

Upstream 2.21.0 (commit 19a867d, revision c8e2a4f6b1d3); the fork keeps its own
revision id. The fork never ported the Game Shelf, but its library_items rows
carry the same steelbook flag, so the same data move applies.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = 'c45etype00001'
down_revision: str | None = 'c0pyf13lds001'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_CASE_TYPE_ENUM = sa.Enum(
    'standard',
    'steelbook',
    'standard_and_steelbook',
    name='casetype',
    native_enum=False,
    create_constraint=True,
)


def upgrade() -> None:
    # A copy that came with both a standard case and a separate Steelbook (e.g. some
    # anniversary editions) needs a third value, so the yes/no flag becomes a case type.
    with op.batch_alter_table('library_items') as batch_op:
        batch_op.add_column(
            sa.Column(
                'case_type',
                _CASE_TYPE_ENUM,
                nullable=False,
                server_default='standard',
                comment="Only meaningful when format=physical — standard case, Steelbook, or both",
            )
        )
    op.execute("UPDATE library_items SET case_type = 'steelbook' WHERE steelbook")
    with op.batch_alter_table('library_items') as batch_op:
        batch_op.drop_column('steelbook')


def downgrade() -> None:
    with op.batch_alter_table('library_items') as batch_op:
        batch_op.add_column(
            sa.Column(
                'steelbook',
                sa.Boolean(),
                nullable=False,
                server_default=sa.false(),
                comment="Only meaningful when format=physical — a Steelbook/metal-case copy vs. a standard case",
            )
        )
    # Both Steelbook values map back to the flag.
    op.execute("UPDATE library_items SET steelbook = true WHERE case_type <> 'standard'")
    with op.batch_alter_table('library_items') as batch_op:
        # The column's CHECK goes first, or the rebuilt table would still name the column.
        for check in sa.inspect(op.get_bind()).get_check_constraints('library_items'):
            if check['name'] and 'case_type IN' in check['sqltext']:
                batch_op.drop_constraint(op.f(check['name']), type_='check')
        batch_op.drop_column('case_type')
