"""Load test for a running server: N concurrent live clients streaming simulated data.

Run on the Raspberry Pi while watching `top`, then compare against docs/deployment/performance.md.
  python scripts/benchmarking/benchmark.py --url http://localhost --user student --clients 5 --seconds 60
"""
import argparse
import asyncio
import getpass
import json
import resource
import statistics
import time

import httpx
import websockets


async def client(url: str, token: str, seconds: float, channels: list[str], stats: dict) -> None:
    ws_url = url.replace("http", "ws", 1) + "/api/v1/ws/live"
    async with websockets.connect(ws_url, max_size=2**20) as ws:
        await ws.send(json.dumps({"action": "auth", "token": token}))
        await ws.send(json.dumps({"action": "subscribe", "channels": channels}))
        end, last = time.monotonic() + seconds, time.monotonic()
        while time.monotonic() < end:
            msg = json.loads(await asyncio.wait_for(ws.recv(), 5))
            now = time.monotonic()
            if msg["type"] == "waveform":
                stats["samples"] += len(msg["samples"])
                stats["gaps"].append(now - last)
                last = now


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://localhost:8000")
    ap.add_argument("--user", required=True)
    ap.add_argument("--clients", type=int, default=3)
    ap.add_argument("--seconds", type=float, default=30)
    ap.add_argument("--channels", default="ECG,EEG,EMG,RESP")
    a = ap.parse_args()
    password = getpass.getpass(f"Password for {a.user}: ")
    token = httpx.post(f"{a.url}/api/v1/auth/login", json={"username": a.user, "password": password}).json()["token"]
    stats = {"samples": 0, "gaps": []}
    started = time.monotonic()
    await asyncio.gather(*(client(a.url, token, a.seconds, a.channels.split(","), stats) for _ in range(a.clients)))
    elapsed = time.monotonic() - started
    gaps = sorted(stats["gaps"])
    print(f"clients={a.clients} channels={a.channels} duration={elapsed:.1f}s")
    print(f"samples received: {stats['samples']} ({stats['samples'] / elapsed:.0f}/s total)")
    if gaps:
        print(f"message gap ms: median {statistics.median(gaps) * 1000:.0f}, p99 {gaps[int(len(gaps) * 0.99)] * 1000:.0f}, max {gaps[-1] * 1000:.0f}")
    print(f"benchmark client peak RSS: {resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024:.0f} MB")


if __name__ == "__main__":
    asyncio.run(main())
