"""add job run logs

Revision ID: d2f6a8c4e1b9
Revises: 17d3b51ec22a
Create Date: 2026-11-30

One row per job run (Settings -> Jobs -> Logs): trigger, timing, outcome and captured log
lines, pruned to the newest 25 per job by the app itself. Ported from upstream 2.11.0
(commit 85d7e6e); the fork keeps upstream's revision id and chains off the current fork
head. Deliberately outside backups and reset, like job_schedules: operational history,
not library data.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = 'd2f6a8c4e1b9'
down_revision: str | None = '17d3b51ec22a'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        'job_run_logs',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('job_id', sa.String(length=100), nullable=False),
        sa.Column('trigger', sa.String(length=20), nullable=False),
        sa.Column('status', sa.String(length=20), nullable=False),
        sa.Column('started_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('finished_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('result', sa.JSON(), nullable=True),
        sa.Column('error', sa.Text(), nullable=True),
        sa.Column('lines', sa.JSON(), nullable=True),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_job_run_logs_job_id_started_at', 'job_run_logs', ['job_id', 'started_at'])


def downgrade() -> None:
    op.drop_index('ix_job_run_logs_job_id_started_at', table_name='job_run_logs')
    op.drop_table('job_run_logs')
