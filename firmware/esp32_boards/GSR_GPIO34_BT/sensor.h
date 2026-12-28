// Bench only. Use a simulator or test load. Keep electrodes off people.
// Original ESP32 Dev Module, Grove GSR powered from 3V3, SIG on GPIO34.
// Both terminals use CR or LF. A command from either controls the same stream.
// Bench use only. Remove the test resistor before any finger measurements.
#include <Arduino.h>
#include <BluetoothSerial.h>
#include <ctype.h>
#include <string.h>
#include "aiota_wifi.h"  // AIOTA: optional Wi-Fi link (see aiota_wifi.h)
#if !defined(CONFIG_IDF_TARGET_ESP32)
#error Select the original ESP32 Dev Module with Bluetooth Classic SPP.
#endif

BluetoothSerial SerialBT;
AiotaWifi wifi;
constexpr int GSR_PIN = 34;
constexpr char DEVICE[] = "SH-GSR-001";
struct CommandLine {
  char data[32];
  unsigned used;
  bool overflow;
};
CommandLine usb = {}, radio = {};
bool active = false, singleShot = false, linked = false;
uint32_t lastSample = 0;
unsigned long sequence = 0;
unsigned countADC, sumADC, sumMV, lowADC, highADC, rails;

void sendJSON(const char *line) {
  Serial.println(line);
  if (SerialBT.hasClient()) SerialBT.println(line);
  wifi.println(line);
}

void clearWindow() {
  countADC = sumADC = sumMV = highADC = rails = 0;
  lowADC = 4095;
}

void reportStatus() {
  char line[192];
  snprintf(line, sizeof(line),
    "{\"type\":\"status\",\"device_id\":\"%s\",\"gpio\":34,\"running\":%s,\"bluetooth_connected\":%s}",
    DEVICE, active ? "true" : "false", SerialBT.hasClient() ? "true" : "false");
  sendJSON(line);
}

void executeCommand(const char *cmd) {
  if (wifi.command(cmd)) return;
  if (!strcmp(cmd,"START") || !strcmp(cmd,"READ")) {
    if (active && !strcmp(cmd,"READ")) {
      sendJSON("{\"type\":\"error\",\"message\":\"STOP before READ\"}");
      return;
    }
    singleShot = !strcmp(cmd,"READ");
    active = true;
    clearWindow();
    lastSample = millis();
    sendJSON(singleShot ? "{\"type\":\"ack\",\"command\":\"READ\"}" :
                          "{\"type\":\"ack\",\"command\":\"START\"}");
  } else if (!strcmp(cmd,"STOP")) {
    active = singleShot = false;
    clearWindow();
    sendJSON("{\"type\":\"ack\",\"command\":\"STOP\"}");
  } else if (!strcmp(cmd,"STATUS")) {
    reportStatus();
  } else if (!strcmp(cmd,"HELP")) {
    sendJSON("{\"commands\":[\"START\",\"STOP\",\"READ\",\"STATUS\",\"HELP\"]}");
  } else {
    sendJSON("{\"type\":\"error\",\"message\":\"Unknown command. Send HELP\"}");
  }
}

void pollCommands(Stream &port, CommandLine &buf) {
  for (int i=0; i<64 && port.available()>0; ++i) {
    int c = port.read();
    if (c < 0) break;
    if (c == '\r' || c == '\n') {
      if (buf.overflow) sendJSON("{\"type\":\"error\",\"message\":\"Invalid or long command\"}");
      else if (buf.used) {
        buf.data[buf.used] = 0;
        executeCommand(buf.data);
      }
      buf.used = 0;
      buf.overflow = false;
    } else if (c != ' ' && c != '\t') {
      if (c < 32 || c > 126 || buf.used >= sizeof(buf.data)-1) buf.overflow = true;
      else buf.data[buf.used++] = (char)toupper(c);
    }
  }
}

void sampleGSR() {
  uint32_t now = millis();
  if (!active || now-lastSample < 4) return;
  lastSample = now;
  unsigned raw = analogRead(GSR_PIN);
  sumADC += raw;
  sumMV += analogReadMilliVolts(GSR_PIN); // Separate conversion for voltage
  if (raw < lowADC) lowADC = raw;
  if (raw > highADC) highADC = raw;
  if (raw <= 10 || raw >= 4085) ++rails;
  if (++countADC < 50) return;
  char line[480];
  snprintf(line, sizeof(line),
    "{\"type\":\"measurement\",\"device_id\":\"%s\",\"sensor\":\"GROVE_GSR\","
    "\"sequence\":%lu,\"uptime_ms\":%lu,\"samples\":50,\"gsr_adc\":%.2f,"
    "\"adc_min\":%u,\"adc_max\":%u,\"adc_p2p\":%u,\"sensor_output_v\":%.4f,"
    "\"rail_samples\":%u,\"status\":\"%s\",\"bluetooth_connected\":%s,"
    "\"calibration\":\"UNVALIDATED\",\"clinical_use\":false}",
    DEVICE, ++sequence, (unsigned long)now, sumADC/50.0, lowADC, highADC,
    highADC-lowADC, sumMV/50000.0, rails, rails ? "CHECK_SATURATION" : "RAW_ACQUISITION",
    SerialBT.hasClient() ? "true" : "false");
  sendJSON(line);
  clearWindow();
  if (singleShot) active = singleShot = false;
}

void setup() {
  Serial.begin(115200);
  pinMode(GSR_PIN, INPUT);
  analogReadResolution(12);
  analogSetPinAttenuation(GSR_PIN, ADC_11db);
  // begin returns bool or BTStatus depending on the ESP32 core.
  (void)SerialBT.begin(DEVICE);
  wifi.begin(DEVICE, sendJSON);
  reportStatus();
}

void loop() {
  bool connected = SerialBT.hasClient();
  if (connected != linked) {
    linked = connected;
    radio = {};
    reportStatus();
  }
  pollCommands(Serial, usb);
  if (linked) pollCommands(SerialBT, radio);
  wifi.loop(executeCommand);
  sampleGSR();
  delay(1);
}
