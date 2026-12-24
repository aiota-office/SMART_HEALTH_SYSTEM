// SMART_HEALTH_IOT_CODES | DFRobot SEN0213 | ESP32-WROOM-32
// Educational bench prototype only; NOT a medical device.
// Never attach body electrodes during mains/USB-powered bench tests.
// For body-connected development use an appropriate independent battery
// supply without wired USB/mains connections and qualified safety review.

#include <Arduino.h>
#include "BluetoothSerial.h"
#include "aiota_wifi.h"  // optional Wi-Fi; enabled by wifi_secrets.h
#include <ctype.h>
#include <stdio.h>
#include <string.h>

BluetoothSerial SerialBT;
AiotaWifi wifi;

constexpr char DEVICE[] = "SH-ECG-001";
constexpr uint8_t ECG_PIN = 34;
constexpr float R1_OHMS = 2200.0f;   // Sensor OUT -> GPIO34
constexpr float R2_OHMS = 10000.0f;  // GPIO34 -> GND
constexpr float DIVIDER_GAIN = (R1_OHMS + R2_OHMS) / R2_OHMS;
constexpr uint32_t SAMPLE_HZ = 250;
constexpr uint32_t PERIOD_US = 1000000UL / SAMPLE_HZ;
constexpr uint8_t BATCH = 25;

bool streaming = false;
bool btWasConnected = false;
uint32_t nextSample = 0, firstUs = 0, lastUs = 0;
uint32_t seq = 0, total = 0, missed = 0;
uint16_t raw[BATCH];
uint8_t count = 0;
char json[1024];

struct CommandBuffer {
  char data[48];
  size_t size = 0;
  bool overflow = false;
};
CommandBuffer usbCommand, btCommand;

bool btConnected() { return SerialBT.hasClient(); }

void sendJson(const char *line) {
  Serial.println(line);
  if (btConnected()) SerialBT.println(line);
  wifi.println(line);
}

void resetCounters() {
  seq = total = missed = 0;
  count = 0;
  firstUs = lastUs = 0;
}

void ack(const char *cmd, bool ok, const char *state) {
  snprintf(json, sizeof(json),
    "{\"schema_version\":\"1.0\",\"type\":\"ack\",\"device_id\":\"%s\","
    "\"command\":\"%s\",\"ok\":%s,\"state\":\"%s\"}",
    DEVICE, cmd, ok ? "true" : "false", state);
  sendJson(json);
}

void statusReport() {
  snprintf(json, sizeof(json),
    "{\"schema_version\":\"1.0\",\"type\":\"status\",\"device_id\":\"%s\","
    "\"sensor\":\"DFROBOT_SEN0213\",\"mode\":\"%s\","
    "\"bluetooth_connected\":%s,\"gpio\":%u,\"adc_bits\":12,"
    "\"sampling_hz_nominal\":%lu,\"r1_ohms\":%.0f,\"r2_ohms\":%.0f,"
    "\"voltage_correction\":%.4f,\"samples_total\":%lu,"
    "\"missed_samples_total\":%lu,\"measurement_valid\":false,"
    "\"calibration\":\"UNVALIDATED\",\"clinical_use\":false}",
    DEVICE, streaming ? "STREAMING" : "IDLE",
    btConnected() ? "true" : "false", (unsigned)ECG_PIN,
    (unsigned long)SAMPLE_HZ, R1_OHMS, R2_OHMS, DIVIDER_GAIN,
    (unsigned long)total, (unsigned long)missed);
  sendJson(json);
}

bool nearRail(uint16_t v) { return v <= 20 || v >= 4075; }

void readOnce() {
  unsigned a = analogRead(ECG_PIN);
  // Independent ADC conversion, not an exact voltage of the raw sample.
  unsigned long mv = analogReadMilliVolts(ECG_PIN);
  snprintf(json, sizeof(json),
    "{\"schema_version\":\"1.0\",\"type\":\"diagnostic\",\"device_id\":\"%s\","
    "\"ecg_adc\":%u,\"adc_input_v\":%.4f,\"sensor_output_v_est\":%.4f,"
    "\"status\":\"%s\",\"measurement_valid\":false,\"clinical_use\":false}",
    DEVICE, a, mv / 1000.0, mv * DIVIDER_GAIN / 1000.0,
    nearRail(a) ? "ADC_NEAR_RAIL" : "RAW_ACQUISITION");
  sendJson(json);
}

void processCommand(char *cmd) {
  while (*cmd && isspace((unsigned char)*cmd)) ++cmd;
  size_t n = strlen(cmd);
  while (n && isspace((unsigned char)cmd[n-1])) cmd[--n] = '\0';
  for (size_t i = 0; i < n; ++i) cmd[i] = toupper((unsigned char)cmd[i]);
  if (!n) return;

  if (!strcmp(cmd, "START") || !strcmp(cmd, "S")) {
    if (!streaming) {
      resetCounters();
      // Finish acknowledgment before scheduling the first sample.
      ack("START", true, "STREAMING");
      nextSample = micros();
      streaming = true;
    } else {
      ack("START", true, "STREAMING");
    }
  } else if (!strcmp(cmd, "STOP") || !strcmp(cmd, "X")) {
    streaming = false;
    count = 0; // discard unfinished packet
    ack("STOP", true, "IDLE");
  } else if (!strcmp(cmd, "STATUS")) {
    statusReport();
  } else if (!strcmp(cmd, "READ")) {
    readOnce();
  } else if (!strcmp(cmd, "RESET")) {
    streaming = false;
    resetCounters();
    ack("RESET", true, "IDLE");
  } else if (!strcmp(cmd, "HELP")) {
    sendJson("{\"schema_version\":\"1.0\",\"type\":\"help\","
      "\"device_id\":\"SH-ECG-001\",\"commands\":[\"START\",\"STOP\","
      "\"STATUS\",\"READ\",\"RESET\",\"HELP\"],"
      "\"aliases\":{\"S\":\"START\",\"X\":\"STOP\"}}");
  } else {
    ack("UNKNOWN", false, "INVALID_COMMAND");
  }
}

void pollCommands(Stream &port, CommandBuffer &b) {
  // Limit work per loop so a busy command port does not starve ADC.
  for (unsigned i = 0; i < 32 && port.available(); ++i) {
    int c = port.read();
    if (c < 0) break;
    if (c == '\r' || c == '\n') {
      if (b.overflow) {
        ack("UNKNOWN", false, "COMMAND_TOO_LONG");
      } else if (b.size) {
        b.data[b.size] = '\0';
        processCommand(b.data);
      }
      b.size = 0;
      b.overflow = false;
    } else if (!b.overflow) {
      if (b.size < sizeof(b.data) - 1) b.data[b.size++] = (char)c;
      else b.overflow = true;
    }
  }
}

void emitBatch() {
  uint16_t minimum = 4095, maximum = 0;
  uint32_t sum = 0;
  unsigned rails = 0;
  for (unsigned i = 0; i < BATCH; ++i) {
    if (raw[i] < minimum) minimum = raw[i];
    if (raw[i] > maximum) maximum = raw[i];
    sum += raw[i];
    if (nearRail(raw[i])) ++rails;
  }

  float mean = (float)sum / BATCH;
  uint16_t p2p = maximum - minimum;
  const char *quality = rails >= 5 ? "ADC_NEAR_RAIL" :
                        p2p < 5 ? "FLAT_SIGNAL" : "RAW_ACQUISITION";
  uint32_t durationUs = lastUs - firstUs;
  float actualHz = durationUs ? (BATCH - 1) * 1000000.0f / durationUs : 0;

  // An additional calibrated millivolt conversion at end of packet.
  // It is not calculated from the raw ADC average.
  unsigned long mv = analogReadMilliVolts(ECG_PIN);
  int pos = snprintf(json, sizeof(json),
    "{\"schema_version\":\"1.0\",\"type\":\"measurement\",\"device_id\":\"%s\","
    "\"sensor\":\"DFROBOT_SEN0213\",\"sequence\":%lu,\"uptime_ms\":%lu,"
    "\"bluetooth_connected\":%s,\"sampling_hz_nominal\":%lu,"
    "\"sampling_hz_observed\":%.2f,\"samples\":%u,"
    "\"missed_samples_total\":%lu,\"measurements\":{"
    "\"adc_min\":%u,\"adc_max\":%u,\"adc_mean\":%.2f,\"adc_p2p\":%u,"
    "\"rail_samples\":%u,\"adc_input_v_last_est\":%.4f,"
    "\"sensor_output_v_last_est\":%.4f,\"heart_rate_bpm\":null,\"ecg_adc\":[",
    DEVICE, (unsigned long)++seq, (unsigned long)millis(),
    btConnected() ? "true" : "false", (unsigned long)SAMPLE_HZ,
    actualHz, (unsigned)BATCH, (unsigned long)missed,
    (unsigned)minimum, (unsigned)maximum, mean, (unsigned)p2p, rails,
    mv / 1000.0, mv * DIVIDER_GAIN / 1000.0);
  if (pos < 0 || (size_t)pos >= sizeof(json)) return;
  for (unsigned i = 0; i < BATCH; ++i) {
    int written = snprintf(json + pos, sizeof(json) - pos, "%s%u",
                           i ? "," : "", (unsigned)raw[i]);
    if (written < 0 || (size_t)written >= sizeof(json) - pos) return;
    pos += written;
  }
  int written = snprintf(json + pos, sizeof(json) - pos,
    "]},\"status\":\"%s\",\"measurement_valid\":false,"
    "\"calibration\":\"UNVALIDATED\",\"clinical_use\":false}", quality);
  if (written >= 0 && (size_t)written < sizeof(json) - pos) sendJson(json);
}

void acquire() {
  uint32_t now = micros();
  int32_t late = (int32_t)(now - nextSample);
  if (late < 0) return;

  // Never backfill missed samples; count lost sampling slots.
  uint32_t skipped = (uint32_t)late / PERIOD_US;
  missed += skipped;
  nextSample += (skipped + 1) * PERIOD_US;

  if (count == 0) firstUs = now;
  lastUs = now;
  raw[count++] = analogRead(ECG_PIN);
  ++total;
  if (count == BATCH) {
    emitBatch();
    count = 0;
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(ECG_PIN, INPUT);
  analogReadResolution(12);
  analogSetPinAttenuation(ECG_PIN, ADC_11db);
  // Standalone call avoids bool conversion errors in ESP32 core 4.x.
  // Pairing and hasClient() confirm the actual SPP connection.
  SerialBT.begin(DEVICE);
  wifi.begin(DEVICE, sendJson);
  sendJson("{\"schema_version\":\"1.0\",\"type\":\"boot\","
    "\"device_id\":\"SH-ECG-001\",\"mode\":\"IDLE\","
    "\"bluetooth_start_requested\":true,\"next_command\":\"HELP\"}");
  statusReport();
}

void loop() {
  if (streaming) acquire();
  pollCommands(Serial, usbCommand);
  wifi.loop(processCommand);
  bool linked = btConnected();
  if (linked) pollCommands(SerialBT, btCommand);
  else if (btWasConnected) {
    btCommand.size = 0;
    btCommand.overflow = false;
  }
  btWasConnected = linked;
  delay(1);
}
