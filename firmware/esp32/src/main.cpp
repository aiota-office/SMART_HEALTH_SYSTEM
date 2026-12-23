// AIOTA ESP32 gateway: UART frames from the Mega -> JSON -> MQTT.
// Wiring: Mega TX1 (D18, 5 V) -> 1k/2k divider -> GPIO16. GPIO17 -> Mega RX1 (D19). Common ground.
// NEVER connect a 5 V output directly to an ESP32 pin.
#include <Arduino.h>
#include <ArduinoJson.h>
#include <PubSubClient.h>
#include <WiFi.h>
#include "secrets.h"

#define FW_VERSION "0.1.0"
const char *PREFIX = "aiota/healthlab/v1/devices/" DEVICE_ID "/";

WiFiClient net;
PubSubClient mqtt(net);

// Bounded buffer of pending messages: when the network is down the oldest are dropped.
struct Pending { char kind[12]; String body; };
const size_t QUEUE = 32;
Pending queueData[QUEUE];
size_t head = 0, used = 0;
uint32_t dropped = 0, badFrames = 0;

void enqueue(const char *kind, const String &body) {
  if (used == QUEUE) { head = (head + 1) % QUEUE; used--; dropped++; }
  Pending &slot = queueData[(head + used) % QUEUE];
  strlcpy(slot.kind, kind, sizeof(slot.kind));
  slot.body = body;
  used++;
}

int split(char *text, char separator, char **out, int limit) {
  int n = 0;
  out[n++] = text;
  for (char *p = text; *p && n < limit; p++)
    if (*p == separator) { *p = 0; out[n++] = p + 1; }
  return n;
}

void handleFrame(char *line) {
  char *star = strrchr(line, '*');
  if (line[0] != '$' || !star) { badFrames++; return; }
  uint8_t sum = 0;
  for (char *p = line + 1; p < star; p++) sum ^= static_cast<uint8_t>(*p);
  if (strtoul(star + 1, nullptr, 16) != sum) { badFrames++; return; }
  *star = 0;
  char *f[9];
  const int n = split(line + 1, ',', f, 9);
  JsonDocument doc;
  doc["schema_version"] = 1;
  doc["device_id"] = DEVICE_ID;
  if (!strcmp(f[0], "AE1") && n == 4) {
    doc["level"] = f[2];
    doc["message"] = f[3];
  } else {
    if (n < 8) { badFrames++; return; }
    String sensor = String(DEVICE_ID) + "-" + f[2];
    sensor.toLowerCase();
    doc["sensor_id"] = sensor;
    doc["sensor_type"] = f[2];
    doc["sequence"] = strtoul(f[3], nullptr, 10);
    doc["mode"] = "hardware";
    doc["firmware_version"] = FW_VERSION;
    if (!strcmp(f[0], "AW1") && n == 8) {
      doc["sample_rate"] = atof(f[5]);
      doc["unit"] = f[6];
      doc["adc_resolution_bits"] = 10;
      JsonArray samples = doc["samples"].to<JsonArray>();
      for (char *s = strtok(f[7], ";"); s; s = strtok(nullptr, ";")) samples.add(atof(s));
    } else if (!strcmp(f[0], "AS1") && n == 9) {
      JsonObject m = doc["measurements"][f[5]].to<JsonObject>();
      m["value"] = atof(f[6]);
      m["unit"] = f[7];
      doc["signal_quality"]["status"] = f[8];
    } else { badFrames++; return; }
  }
  String body;
  serializeJson(doc, body);
  enqueue(!strcmp(f[0], "AW1") ? "waveform" : !strcmp(f[0], "AS1") ? "telemetry" : "events", body);
}

void readUart() {
  static char line[600];
  static size_t length = 0;
  while (Serial2.available()) {
    const char c = Serial2.read();
    if (c == '\n') {
      line[length] = 0;
      if (length) handleFrame(line);
      length = 0;
    } else if (c != '\r') {
      if (length < sizeof(line) - 1) line[length++] = c;
      else length = 0;  // oversized line, discard
    }
  }
}

bool publish(const char *kind, const String &body, bool retained = false) {
  return mqtt.publish((String(PREFIX) + kind).c_str(), body.c_str(), retained);
}

void sendStatus() {
  JsonDocument doc;
  doc["schema_version"] = 1;
  doc["device_id"] = DEVICE_ID;
  doc["firmware_version"] = FW_VERSION;
  doc["controller"] = "ESP32";
  doc["ip_address"] = WiFi.localIP().toString();
  doc["rssi"] = WiFi.RSSI();
  doc["uptime_s"] = millis() / 1000;
  String body;
  serializeJson(doc, body);
  publish("status", body);
}

// Reconnects in small steps so UART reading is never blocked for long.
void maintainNetwork() {
  static uint32_t lastTry = 0, backoff = 1000;
  if (WiFi.status() != WL_CONNECTED || mqtt.connected()) return;
  if (millis() - lastTry < backoff) return;
  lastTry = millis();
  if (mqtt.connect(DEVICE_ID, MQTT_USER, MQTT_PASSWORD)) backoff = 1000;
  else backoff = min<uint32_t>(backoff * 2, 30000);
}

void setup() {
  Serial.begin(115200);
  Serial2.setRxBufferSize(4096);
  Serial2.begin(115200, SERIAL_8N1, 16, 17);
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  net.setTimeout(2);
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setBufferSize(2048);
  mqtt.setSocketTimeout(2);
}

void loop() {
  readUart();
  maintainNetwork();
  if (!mqtt.connected()) return;
  mqtt.loop();
  if (used && publish(queueData[head].kind, queueData[head].body)) {
    head = (head + 1) % QUEUE;
    used--;
  }
  static uint32_t lastStatus = 0;
  if (millis() - lastStatus > 5000) {
    lastStatus = millis();
    sendStatus();
    if (dropped || badFrames) Serial.printf("dropped=%lu bad=%lu\n", (unsigned long)dropped, (unsigned long)badFrames);
  }
}
