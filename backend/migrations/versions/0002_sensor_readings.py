"""sensor reading history"""
from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "sensor_readings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("device_uid", sa.String(64), nullable=False),
        sa.Column("sensor", sa.String(40), nullable=False),
        sa.Column("mode", sa.String(20), nullable=False),
        sa.Column("received_at", sa.DateTime(), nullable=False),
        sa.Column("data", sa.JSON(), nullable=False),
    )
    op.create_index("ix_sensor_readings_device_uid", "sensor_readings", ["device_uid"])
    op.create_index("ix_sensor_readings_sensor_time", "sensor_readings", ["sensor", "received_at"])


def downgrade():
    op.drop_index("ix_sensor_readings_sensor_time", "sensor_readings")
    op.drop_index("ix_sensor_readings_device_uid", "sensor_readings")
    op.drop_table("sensor_readings")
