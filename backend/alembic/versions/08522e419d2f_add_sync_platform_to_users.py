"""add per-integration sync platform columns to users

Revision ID: 08522e419d2f
Revises: e4a6c8f0b2d3
Create Date: 2026-11-30 00:00:00.000000

Per-integration sync-platform picker (fork-native):

- users.steam_sync_platform_id / gog_sync_platform_id / epic_sync_platform_id
  hold the platform each store sync lands new copies on, chosen on the
  Integrations page. Null means the store default (Steam: "Steam", GOG:
  gog-galaxy, Epic: PC (Microsoft Windows)). No foreign key — deleting a
  platform must never be blocked by these; a stored id that no longer
  resolves falls back to the default at sync time (see
  app/services/integrations_service.resolve_sync_platform).
"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = '08522e419d2f'
down_revision: str | None = 'e4a6c8f0b2d3'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.add_column(
            sa.Column(
                "steam_sync_platform_id",
                sa.Integer(),
                nullable=True,
                comment="Platform Steam Sync lands new copies on — null means the Steam platform",
            )
        )
        batch_op.add_column(
            sa.Column(
                "gog_sync_platform_id",
                sa.Integer(),
                nullable=True,
                comment="Platform GOG Sync lands new copies on — null means the gog-galaxy platform",
            )
        )
        batch_op.add_column(
            sa.Column(
                "epic_sync_platform_id",
                sa.Integer(),
                nullable=True,
                comment="Platform Epic Store Sync lands new copies on — null means PC (Microsoft Windows)",
            )
        )


def downgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_column("epic_sync_platform_id")
        batch_op.drop_column("gog_sync_platform_id")
        batch_op.drop_column("steam_sync_platform_id")
