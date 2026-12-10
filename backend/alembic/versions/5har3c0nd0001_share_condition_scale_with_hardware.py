"""share one condition scale between game copies and hardware

Revision ID: 5har3c0nd0001
Revises: c0nd1710n0001
Create Date: 2026-12-05

The hardware half of upstream 2.21.0's b4d6f8a0c2e7 (commit 19a867d): consoles
and accessories move to the game copies' condition scale — New (opened,
perfect) becomes Mint, and Very good / Damaged join the allowed values. (The
library_items half is folded into c0nd1710n0001, which created that column
with the final scale directly.)

Upstream 2.24.5 (6cce937) also drops Alembic's leftover scratch tables before
the batch rebuilds: a run that failed part-way through one leaves
_alembic_tmp_<table> behind and the retry would stop at "table already
exists". The remap order upstream fixed in the same commit (drop the CHECK,
remap, re-add) was already the order here — see upgrade().
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = '5har3c0nd0001'
down_revision: str | None = 'c0nd1710n0001'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SHARED = "'sealed', 'mint', 'like_new', 'very_good', 'good', 'fair', 'poor', 'damaged'"
_OLD_HARDWARE = "'sealed', 'new', 'like_new', 'good', 'fair', 'poor'"
_HARDWARE_TABLES = ('user_devices', 'user_accessories')


def _drop_condition_checks(batch_op, table: str) -> None:
    """Drop every CHECK on the condition column, under the names it has now. Those vary with
    the table's history (user_devices kept its pre-rename table's constraint names), so they
    are found by their SQL text rather than by name."""
    for check in sa.inspect(op.get_bind()).get_check_constraints(table):
        if check['name'] and 'condition IN' in check['sqltext']:
            # op.f: the name as it stands, without the naming convention re-applied.
            batch_op.drop_constraint(op.f(check['name']), type_='check')


def _drop_leftover_batch_tables() -> None:
    """A run that failed part-way through a batch rebuild leaves Alembic's scratch copy behind
    (SQLite commits its CREATE before the copy's transaction starts), and the retry would then
    stop at "table _alembic_tmp_... already exists". The real table is untouched by then."""
    for table in _HARDWARE_TABLES:
        op.execute(f"DROP TABLE IF EXISTS _alembic_tmp_{table}")


def upgrade() -> None:
    _drop_leftover_batch_tables()

    # Consoles and accessories move to the shared scale: New becomes Mint. The old CHECK
    # rejects 'mint' outright, so it is dropped before the UPDATE and recreated after —
    # upstream's b4d6f8a0c2e7 updates first, which only works where the old constraint
    # isn't enforced; the fork's migrated databases carry ck_*_hardwarecondition checks
    # that are (verified against a scratch database at the previous head).
    for table in _HARDWARE_TABLES:
        with op.batch_alter_table(table, schema=None) as batch_op:
            _drop_condition_checks(batch_op, table)
        op.execute(f"UPDATE {table} SET condition = 'mint' WHERE condition = 'new'")
        with op.batch_alter_table(table, schema=None) as batch_op:
            batch_op.alter_column(
                'condition', existing_type=sa.String(length=8), type_=sa.String(length=9), existing_nullable=True
            )
            batch_op.create_check_constraint(op.f(f'ck_{table}_copycondition'), f"condition IN ({_SHARED})")


def downgrade() -> None:
    _drop_leftover_batch_tables()

    # Fold the values the old scale didn't have into the nearest one it did — after dropping
    # the shared CHECK, which rejects 'new' (see upgrade).
    for table in _HARDWARE_TABLES:
        with op.batch_alter_table(table, schema=None) as batch_op:
            _drop_condition_checks(batch_op, table)
        op.execute(f"UPDATE {table} SET condition = 'new' WHERE condition = 'mint'")
        op.execute(f"UPDATE {table} SET condition = 'good' WHERE condition = 'very_good'")
        op.execute(f"UPDATE {table} SET condition = 'poor' WHERE condition = 'damaged'")
        with op.batch_alter_table(table, schema=None) as batch_op:
            batch_op.alter_column(
                'condition', existing_type=sa.String(length=9), type_=sa.String(length=8), existing_nullable=True
            )
            batch_op.create_check_constraint(op.f(f'ck_{table}_hardwarecondition'), f"condition IN ({_OLD_HARDWARE})")
