"""Fan-out of live hardware data to WebSocket clients with bounded queues."""
import asyncio


class Hub:
    def __init__(self):
        self.subscribers: set[asyncio.Queue] = set()
        self.loop: asyncio.AbstractEventLoop | None = None
        self.dropped = 0

    def subscribe(self) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=200)
        self.subscribers.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue) -> None:
        self.subscribers.discard(q)

    def publish(self, message: dict) -> None:
        for q in list(self.subscribers):
            if q.full():  # backpressure: a slow client loses the oldest data, memory stays bounded
                q.get_nowait()
                self.dropped += 1
            q.put_nowait(message)

    def publish_threadsafe(self, message: dict) -> None:
        if self.loop and self.loop.is_running():
            self.loop.call_soon_threadsafe(self.publish, message)


hub = Hub()
