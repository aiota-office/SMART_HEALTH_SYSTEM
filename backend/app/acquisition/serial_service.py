"""Direct USB serial acquisition (ATmega2560 -> this computer)."""
import logging
import threading

import serial
from serial.tools import list_ports

from . import protocol
from .ingest import ingestor

log = logging.getLogger("aiota.serial")


class SerialService:
    def __init__(self):
        self.thread: threading.Thread | None = None
        self.stop_flag = threading.Event()
        self.state = {"running": False, "port": None, "baud": None, "frames": 0, "bad_frames": 0, "error": None}

    @staticmethod
    def ports() -> list[dict]:
        return [{"port": p.device, "description": p.description} for p in list_ports.comports()]

    def start(self, port: str, baud: int) -> None:
        self.stop()
        link = serial.Serial(port, baud, timeout=1)  # raises SerialException if unavailable
        self.stop_flag.clear()
        self.state.update(running=True, port=port, baud=baud, frames=0, bad_frames=0, error=None)
        self.thread = threading.Thread(target=self._run, args=(link,), daemon=True)
        self.thread.start()

    def process_line(self, line: str) -> bool:
        try:
            frame = protocol.parse_frame(line)
        except protocol.FrameError:
            self.state["bad_frames"] += 1
            return False
        self.state["frames"] += 1
        return ingestor.handle(frame["kind"], frame["message"], "serial")

    def _run(self, link) -> None:
        try:
            with link:
                while not self.stop_flag.is_set():
                    raw = link.readline()
                    if raw:
                        self.process_line(raw.decode("ascii", errors="replace"))
        except (serial.SerialException, OSError) as exc:
            self.state["error"] = str(exc)
            log.error("Serial acquisition stopped: %s", exc)
        finally:
            self.state["running"] = False

    def stop(self) -> None:
        self.stop_flag.set()
        if self.thread:
            self.thread.join(timeout=3)
            self.thread = None


serial_service = SerialService()
