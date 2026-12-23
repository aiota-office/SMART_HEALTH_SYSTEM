from datetime import datetime, timezone

from sqlalchemy import JSON, Boolean, Column, DateTime, Float, ForeignKey, Index, Integer, LargeBinary, String, Table, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..core.db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def fk(target: str, *, nullable: bool = True, ondelete: str | None = None):
    return mapped_column(ForeignKey(target, ondelete=ondelete), nullable=nullable, index=True)


class Row:
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


role_permissions = Table(
    "role_permissions",
    Base.metadata,
    Column("role_id", ForeignKey("roles.id", ondelete="CASCADE"), primary_key=True),
    Column("permission_id", ForeignKey("permissions.id", ondelete="CASCADE"), primary_key=True),
)


class Institution(Row, Base):
    __tablename__ = "institutions"
    name: Mapped[str] = mapped_column(String(200), unique=True)


class Permission(Row, Base):
    __tablename__ = "permissions"
    code: Mapped[str] = mapped_column(String(64), unique=True)


class Role(Row, Base):
    __tablename__ = "roles"
    name: Mapped[str] = mapped_column(String(64), unique=True)
    permissions: Mapped[list[Permission]] = relationship(secondary=role_permissions, lazy="selectin")


class Course(Row, Base):
    __tablename__ = "courses"
    institution_id: Mapped[int] = fk("institutions.id", nullable=False)
    name: Mapped[str] = mapped_column(String(200))


class Batch(Row, Base):
    __tablename__ = "batches"
    course_id: Mapped[int] = fk("courses.id", nullable=False, ondelete="CASCADE")
    name: Mapped[str] = mapped_column(String(100))


class User(Row, Base):
    __tablename__ = "users"
    username: Mapped[str] = mapped_column(String(80), unique=True, index=True)
    full_name: Mapped[str] = mapped_column(String(160), default="")
    password_hash: Mapped[str] = mapped_column(String(255))
    role_id: Mapped[int] = fk("roles.id", nullable=False)
    institution_id: Mapped[int | None] = fk("institutions.id")
    batch_id: Mapped[int | None] = fk("batches.id", ondelete="SET NULL")
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    token_version: Mapped[int] = mapped_column(Integer, default=0)
    ai_consent: Mapped[bool] = mapped_column(Boolean, default=False)
    role: Mapped[Role] = relationship(lazy="joined")


class Student(Row, Base):
    __tablename__ = "students"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    roll_number: Mapped[str] = mapped_column(String(60), default="")


class Faculty(Row, Base):
    __tablename__ = "faculty"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    department: Mapped[str] = mapped_column(String(120), default="")


class Device(Row, Base):
    __tablename__ = "devices"
    device_uid: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(120))
    group_name: Mapped[str] = mapped_column(String(80), default="")
    controller: Mapped[str] = mapped_column(String(40))
    connection: Mapped[str] = mapped_column(String(20), default="mqtt")
    capabilities: Mapped[list] = mapped_column(JSON, default=list)
    firmware_version: Mapped[str] = mapped_column(String(32), default="")
    hardware_revision: Mapped[str] = mapped_column(String(32), default="")
    ip_address: Mapped[str] = mapped_column(String(64), default="")
    rssi: Mapped[int | None] = mapped_column(Integer, nullable=True)
    battery: Mapped[float | None] = mapped_column(Float, nullable=True)
    uptime_s: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_heartbeat: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    packets_received: Mapped[int] = mapped_column(Integer, default=0)
    packets_lost: Mapped[int] = mapped_column(Integer, default=0)
    config: Mapped[dict] = mapped_column(JSON, default=dict)


class Sensor(Row, Base):
    __tablename__ = "sensors"
    sensor_uid: Mapped[str] = mapped_column(String(64), unique=True)
    name: Mapped[str] = mapped_column(String(160))
    sku: Mapped[str] = mapped_column(String(40), default="")
    sensor_type: Mapped[str] = mapped_column(String(20))
    quantity: Mapped[int] = mapped_column(Integer, default=1)
    device_id: Mapped[int | None] = fk("devices.id", ondelete="SET NULL")


class HardwareConfiguration(Row, Base):
    __tablename__ = "hardware_configurations"
    device_id: Mapped[int] = fk("devices.id", nullable=False, ondelete="CASCADE")
    config: Mapped[dict] = mapped_column(JSON, default=dict)


class FirmwareVersion(Row, Base):
    __tablename__ = "firmware_versions"
    __table_args__ = (UniqueConstraint("target", "version"),)
    target: Mapped[str] = mapped_column(String(40))
    version: Mapped[str] = mapped_column(String(32))
    notes: Mapped[str] = mapped_column(Text, default="")


class ExperimentDefinition(Row, Base):
    __tablename__ = "experiment_definitions"
    code: Mapped[str] = mapped_column(String(20), unique=True)
    title: Mapped[str] = mapped_column(String(200))


class ExperimentAssignment(Row, Base):
    __tablename__ = "experiment_assignments"
    experiment_code: Mapped[str] = mapped_column(ForeignKey("experiment_definitions.code"), index=True)
    batch_id: Mapped[int] = fk("batches.id", nullable=False, ondelete="CASCADE")
    assigned_by: Mapped[int] = fk("users.id", nullable=False)
    instructions: Mapped[str] = mapped_column(Text, default="")
    due_date: Mapped[str] = mapped_column(String(20), default="")


class ExperimentSession(Row, Base):
    __tablename__ = "experiment_sessions"
    user_id: Mapped[int] = fk("users.id", nullable=False)
    name: Mapped[str] = mapped_column(String(160))
    experiment_code: Mapped[str] = mapped_column(String(20), default="", index=True)
    device_uid: Mapped[str] = mapped_column(String(64), default="")
    sensor_uid: Mapped[str] = mapped_column(String(64), default="")
    mode: Mapped[str] = mapped_column(String(20))
    calibration_id: Mapped[int | None] = fk("calibration_profiles.id", ondelete="SET NULL")
    firmware_version: Mapped[str] = mapped_column(String(32), default="")
    ended_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    duration_s: Mapped[float] = mapped_column(Float, default=0)
    channels: Mapped[dict] = mapped_column(JSON, default=dict)
    summary: Mapped[dict] = mapped_column(JSON, default=dict)
    notes: Mapped[str] = mapped_column(Text, default="")
    observations: Mapped[str] = mapped_column(Text, default="")
    faculty_remarks: Mapped[str] = mapped_column(Text, default="")
    grade: Mapped[float | None] = mapped_column(Float, nullable=True)


class ScalarMeasurement(Row, Base):
    __tablename__ = "scalar_measurements"
    session_id: Mapped[int] = fk("experiment_sessions.id", nullable=False, ondelete="CASCADE")
    t: Mapped[float] = mapped_column(Float)
    key: Mapped[str] = mapped_column(String(40))
    value: Mapped[float] = mapped_column(Float)
    unit: Mapped[str] = mapped_column(String(20))


class WaveformChunk(Row, Base):
    """zlib-compressed little-endian float32 samples; one row per few seconds, never per sample."""

    __tablename__ = "waveform_recordings"
    session_id: Mapped[int] = fk("experiment_sessions.id", nullable=False, ondelete="CASCADE")
    channel: Mapped[str] = mapped_column(String(20))
    seq: Mapped[int] = mapped_column(Integer)
    sample_rate: Mapped[float] = mapped_column(Float)
    unit: Mapped[str] = mapped_column(String(20))
    count: Mapped[int] = mapped_column(Integer)
    data: Mapped[bytes] = mapped_column(LargeBinary)


class CalibrationProfile(Row, Base):
    __tablename__ = "calibration_profiles"
    sensor_uid: Mapped[str] = mapped_column(String(64), index=True)
    device_uid: Mapped[str] = mapped_column(String(64), default="")
    offset: Mapped[float] = mapped_column(Float, default=0)
    gain: Mapped[float] = mapped_column(Float, default=1)
    baseline: Mapped[float] = mapped_column(Float, default=0)
    adc_reference_v: Mapped[float] = mapped_column(Float, default=5.0)
    adc_bits: Mapped[int] = mapped_column(Integer, default=10)
    conversion_factor: Mapped[float] = mapped_column(Float, default=1)
    unit: Mapped[str] = mapped_column(String(20), default="V")
    validated: Mapped[bool] = mapped_column(Boolean, default=False)
    reference: Mapped[str] = mapped_column(String(200), default="")
    notes: Mapped[str] = mapped_column(Text, default="")
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_by: Mapped[int | None] = fk("users.id", ondelete="SET NULL")


class DeviceEvent(Row, Base):
    __tablename__ = "device_events"
    device_uid: Mapped[str] = mapped_column(String(64), index=True)
    level: Mapped[str] = mapped_column(String(10))
    message: Mapped[str] = mapped_column(String(400))


class FaultScenario(Row, Base):
    """A randomized fault challenge issued to one user; the answer stays server-side."""

    __tablename__ = "fault_scenarios"
    user_id: Mapped[int] = fk("users.id", nullable=False, ondelete="CASCADE")
    fault_code: Mapped[str] = mapped_column(String(40))
    seed: Mapped[int] = mapped_column(Integer)
    answered: Mapped[bool] = mapped_column(Boolean, default=False)
    correct: Mapped[bool] = mapped_column(Boolean, default=False)
    hints_used: Mapped[int] = mapped_column(Integer, default=0)
    score: Mapped[int] = mapped_column(Integer, default=0)


class Quiz(Row, Base):
    __tablename__ = "quizzes"
    title: Mapped[str] = mapped_column(String(200))
    experiment_code: Mapped[str] = mapped_column(String(20), default="")
    created_by: Mapped[int | None] = fk("users.id", ondelete="SET NULL")
    questions: Mapped[list["Question"]] = relationship(lazy="selectin", cascade="all, delete-orphan", order_by="Question.id")


class Question(Row, Base):
    __tablename__ = "questions"
    quiz_id: Mapped[int] = fk("quizzes.id", nullable=False, ondelete="CASCADE")
    text: Mapped[str] = mapped_column(Text)
    options: Mapped[list] = mapped_column(JSON)
    correct_index: Mapped[int] = mapped_column(Integer)
    explanation: Mapped[str] = mapped_column(Text, default="")


class QuizAttempt(Row, Base):
    __tablename__ = "quiz_attempts"
    quiz_id: Mapped[int] = fk("quizzes.id", nullable=False, ondelete="CASCADE")
    user_id: Mapped[int] = fk("users.id", nullable=False, ondelete="CASCADE")
    answers: Mapped[list] = mapped_column(JSON)
    score: Mapped[int] = mapped_column(Integer)
    total: Mapped[int] = mapped_column(Integer)


class StudentProgress(Row, Base):
    __tablename__ = "student_progress"
    __table_args__ = (UniqueConstraint("user_id", "activity", "ref"),)
    user_id: Mapped[int] = fk("users.id", nullable=False, ondelete="CASCADE")
    activity: Mapped[str] = mapped_column(String(40))
    ref: Mapped[str] = mapped_column(String(60))
    xp: Mapped[int] = mapped_column(Integer, default=0)


class Achievement(Row, Base):
    __tablename__ = "achievements"
    user_id: Mapped[int] = fk("users.id", nullable=False, ondelete="CASCADE")
    badge: Mapped[str] = mapped_column(String(60))


class Report(Row, Base):
    __tablename__ = "reports"
    session_id: Mapped[int] = fk("experiment_sessions.id", nullable=False, ondelete="CASCADE")
    user_id: Mapped[int] = fk("users.id", nullable=False, ondelete="CASCADE")
    format: Mapped[str] = mapped_column(String(10))


class KnowledgeDocument(Row, Base):
    __tablename__ = "knowledge_documents"
    title: Mapped[str] = mapped_column(String(200))
    source: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text)
    uploaded_by: Mapped[int | None] = fk("users.id", ondelete="SET NULL")


class AIConversation(Row, Base):
    __tablename__ = "ai_conversations"
    user_id: Mapped[int] = fk("users.id", nullable=False, ondelete="CASCADE")
    question: Mapped[str] = mapped_column(Text)
    answer: Mapped[str] = mapped_column(Text)
    provider: Mapped[str] = mapped_column(String(20))


class Notification(Row, Base):
    __tablename__ = "notifications"
    user_id: Mapped[int] = fk("users.id", nullable=False, ondelete="CASCADE")
    message: Mapped[str] = mapped_column(String(300))
    read: Mapped[bool] = mapped_column(Boolean, default=False)


class AuditLog(Row, Base):
    __tablename__ = "audit_logs"
    user_id: Mapped[int | None] = fk("users.id", ondelete="SET NULL")
    action: Mapped[str] = mapped_column(String(80))
    detail: Mapped[str] = mapped_column(String(400), default="")


class AppSetting(Row, Base):
    __tablename__ = "application_settings"
    key: Mapped[str] = mapped_column(String(80), unique=True)
    value: Mapped[dict] = mapped_column(JSON)


class SensorReading(Row, Base):
    """One validated reading from a sensor adapter (about 1 per second for the MLX90614)."""

    __tablename__ = "sensor_readings"
    __table_args__ = (Index("ix_sensor_readings_sensor_time", "sensor", "received_at"),)
    device_uid: Mapped[str] = mapped_column(String(64), index=True)
    sensor: Mapped[str] = mapped_column(String(40))
    mode: Mapped[str] = mapped_column(String(20))
    received_at: Mapped[datetime] = mapped_column(DateTime)
    data: Mapped[dict] = mapped_column(JSON)
