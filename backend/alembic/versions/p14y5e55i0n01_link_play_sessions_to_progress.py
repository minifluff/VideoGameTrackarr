"""link play sessions to progress

Revision ID: p14y5e55i0n01
Revises: t0y5l1f300004
Create Date: 2026-12-20

Upstream 2.24.8 (commit b674574, revision a6c8e0f2b4d7): a play session now adds its
minutes to its platform's playtime and remembers how many (counted_minutes), and which
day it was played on (played_on). Existing sessions keep NULL in both: they were never
added, and their time may already be in a playtime typed in by hand. Upstream bumped
their backup format to 19 for these fields; this fork's format stays 3 — the two fields
ride in the backup as optional fields that default to unset.
"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = 'p14y5e55i0n01'
down_revision: str | None = 't0y5l1f300004'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table('play_sessions') as batch_op:
        batch_op.add_column(sa.Column('counted_minutes', sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column('played_on', sa.Date(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('play_sessions') as batch_op:
        batch_op.drop_column('played_on')
        batch_op.drop_column('counted_minutes')
