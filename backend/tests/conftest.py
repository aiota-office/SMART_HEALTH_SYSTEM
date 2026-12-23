import os
import tempfile

os.environ["AIOTA_DATA_DIR"] = tempfile.mkdtemp(prefix="aiota-test-")
os.environ["AIOTA_DEMO_MODE"] = "true"
os.environ["AIOTA_MQTT_HOST"] = ""
os.environ["AIOTA_AI_API_KEY"] = ""

import pytest
from fastapi.testclient import TestClient

from app.core.security import login_limiter
from app.main import app


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c


@pytest.fixture(scope="session")
def auth(client):
    cache = {}

    def get(username: str) -> dict:
        if username not in cache:
            login_limiter.hits.clear()
            r = client.post("/api/v1/auth/login", json={"username": username, "password": "aiota-demo-2026"})
            assert r.status_code == 200, r.text
            cache[username] = {"Authorization": f"Bearer {r.json()['token']}"}
        return cache[username]

    return get
