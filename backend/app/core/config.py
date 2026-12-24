import secrets
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="AIOTA_", env_file=ROOT / ".env", extra="ignore")

    data_dir: Path = ROOT / "data"
    database_url: str = ""
    secret_key: str = ""
    demo_mode: bool = False
    demo_password: str = "aiota-demo-2026"
    token_hours: int = 12
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    frontend_dist: Path = ROOT / "frontend" / "dist"

    mqtt_host: str = ""
    mqtt_port: int = 1883
    mqtt_username: str = ""
    mqtt_password: str = ""

    max_recording_seconds: int = 1800
    max_storage_mb: int = 2048
    history_days: int = 30
    stale_after_seconds: float = 5.0
    wifi_token: str = ""  # optional: sent as "AUTH <token>" to boards on Wi-Fi (must match WIFI_TOKEN in their firmware)
    mock_serial: bool = False  # adds a "MOCK" port that produces clearly labelled simulated MLX90614 lines

    # Optional external AI provider (OpenAI-compatible chat completions endpoint).
    ai_api_key: str = ""
    ai_base_url: str = "https://api.openai.com/v1"
    ai_model: str = ""
    ai_timeout_seconds: float = 30.0
    ai_max_output_tokens: int = 600
    ai_daily_requests_per_user: int = 30

    @property
    def db_url(self) -> str:
        return self.database_url or f"sqlite:///{(self.data_dir / 'aiota.db').as_posix()}"

    def signing_key(self) -> str:
        if self.secret_key:
            return self.secret_key
        path = self.data_dir / "secret.key"
        if not path.exists():
            self.data_dir.mkdir(parents=True, exist_ok=True)
            path.write_text(secrets.token_urlsafe(48), encoding="utf-8")
        return path.read_text(encoding="utf-8").strip()


@lru_cache
def get_settings() -> Settings:
    return Settings()
