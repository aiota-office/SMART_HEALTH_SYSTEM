"""MQTT subscriber. Disabled unless AIOTA_MQTT_HOST is set."""
import logging

import paho.mqtt.client as mqtt

from ..acquisition.ingest import ingestor
from ..acquisition.protocol import TOPIC_PREFIX
from ..core.config import get_settings

log = logging.getLogger("aiota.mqtt")


class MqttService:
    def __init__(self):
        self.client: mqtt.Client | None = None
        self.connected = False

    def start(self) -> None:
        s = get_settings()
        if not s.mqtt_host:
            return
        client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="aiota-backend")
        if s.mqtt_username:
            client.username_pw_set(s.mqtt_username, s.mqtt_password)
        client.on_connect = self._on_connect
        client.on_disconnect = self._on_disconnect
        client.on_message = self._on_message
        client.reconnect_delay_set(1, 30)
        client.connect_async(s.mqtt_host, s.mqtt_port)
        client.loop_start()
        self.client = client

    def _on_connect(self, client, _userdata, _flags, reason_code, _properties):
        if reason_code.is_failure:
            log.error("MQTT connection refused: %s", reason_code)
            return
        self.connected = True
        for kind in ("telemetry", "waveform", "status", "events", "reading"):
            client.subscribe(f"{TOPIC_PREFIX}/+/{kind}", qos=0)

    def _on_disconnect(self, *_args):
        self.connected = False

    def _on_message(self, _client, _userdata, msg):
        try:
            ingestor.handle_raw(msg.topic, msg.payload)
        except Exception:  # one bad message must never stop the network thread
            log.exception("Failed to handle MQTT message")

    def publish_config(self, device_id: str, payload: str) -> bool:
        if not (self.client and self.connected):
            return False
        self.client.publish(f"{TOPIC_PREFIX}/{device_id}/config", payload, qos=1, retain=True)
        return True

    def stop(self) -> None:
        if self.client:
            self.client.loop_stop()
            self.client.disconnect()
            self.client = None


mqtt_service = MqttService()
