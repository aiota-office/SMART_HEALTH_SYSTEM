// Bench only. Use a simulator or test load. Keep electrodes off people.
// DFRobot SEN0206 / original ESP32-WROOM-32. USB 115200, Bluetooth Classic SPP.
// VCC -> 3V3, GND -> GND, SDA -> IO21, SCL -> IO22.
// Send HELP with LF or CR. Both terminals share one stream. Starts idle.
#include <Arduino.h>
#include <Wire.h>
#include <BluetoothSerial.h>
#include <ctype.h>
#include <string.h>
#include "aiota_wifi.h"  // AIOTA: optional Wi-Fi link (see aiota_wifi.h)
#if !defined(CONFIG_BT_SPP_ENABLED)
#error Select the original ESP32 Dev Module with Bluetooth Classic SPP.
#endif

BluetoothSerial radio;
AiotaWifi wifi;
constexpr uint8_t addr = 0x5A;
bool streaming = false;
unsigned long lastSample = 0, seq = 0;
char usbLine[32], btLine[32];
size_t usbUsed = 0, btUsed = 0;

const char *flag(bool b) { return b ? "true" : "false"; }

void publish(const char *line) {
  Serial.println(line);
  if (radio.hasClient()) radio.println(line);
  wifi.println(line);
}

// SMBus read word including packet error code (CRC-8, polynomial 0x07).
const char *readTemp(uint8_t reg, double &c) {
  Wire.beginTransmission(addr);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return "I2C_WRITE_ERROR";
  if (Wire.requestFrom(addr, size_t(3)) != 3) return "I2C_READ_ERROR";
  uint8_t lo = Wire.read(), hi = Wire.read(), pec = Wire.read();
  uint8_t bytes[] = {uint8_t(addr << 1), reg, uint8_t((addr << 1) | 1), lo, hi};
  uint8_t crc = 0;
  for (uint8_t b : bytes) {
    crc ^= b;
    for (int i = 0; i < 8; ++i)
      crc = (crc << 1) ^ ((crc & 0x80) ? 0x07 : 0);
  }
  if (crc != pec) return "PEC_ERROR";
  uint16_t raw = (uint16_t(hi) << 8) | lo;
  if (!raw || (raw & 0x8000)) return "SENSOR_ERROR";
  c = raw * 0.02 - 273.15;
  return nullptr;
}

void measure() {
  double ambient = 0, object = 0;
  const char *err = readTemp(0x06, ambient);
  if (!err) err = readTemp(0x07, object);
  char values[100], line[440];
  if (err) strcpy(values, "\"ambient_c\":null,\"object_c\":null,\"object_f\":null");
  else snprintf(values, sizeof values,
    "\"ambient_c\":%.2f,\"object_c\":%.2f,\"object_f\":%.2f",
    ambient, object, object * 1.8 + 32);
  snprintf(line, sizeof line,
    "{\"type\":\"measurement\",\"device_id\":\"SH-TEMP-001\",\"sensor\":\"MLX90614-DCC\","
    "\"sequence\":%lu,\"uptime_ms\":%lu,%s,\"status\":\"%s\",\"bluetooth_connected\":%s,"
    "\"calibration\":\"UNVALIDATED\",\"clinical_use\":false}",
    ++seq, (unsigned long)millis(), values, err ? err : "OK", flag(radio.hasClient()));
  publish(line);
}

void reportState() {
  char line[220];
  snprintf(line, sizeof line,
    "{\"type\":\"status\",\"device_id\":\"SH-TEMP-001\",\"streaming\":%s,"
    "\"interval_ms\":1000,\"bluetooth_connected\":%s}",flag(streaming),flag(radio.hasClient()));
  publish(line);
}

void command(const char *cmd) {
  if (wifi.command(cmd)) return;
  if (!strcmp(cmd,"START") || !strcmp(cmd,"C")) {
    streaming = true;
    reportState();
    lastSample = millis();
    measure();
  } else if (!strcmp(cmd,"STOP") || !strcmp(cmd,"X")) {
    streaming = false;
    reportState();
  } else if (!strcmp(cmd,"READ") || !strcmp(cmd,"S")) measure();
  else if (!strcmp(cmd,"STATUS")) reportState();
  else if (!strcmp(cmd,"HELP"))
    publish("{\"type\":\"help\",\"commands\":[\"READ/S\",\"START/C\",\"STOP/X\",\"STATUS\",\"HELP\"]}");
  else publish("{\"type\":\"error\",\"status\":\"UNKNOWN_COMMAND\"}");
}

void pollPort(Stream &port, char *line, size_t &used) {
  for (int i=0; i<64 && port.available(); ++i) {
    int ch = port.read();
    if (ch < 0) break;
    if (ch == '\r' || ch == '\n') {
      if (used >= 32) publish("{\"type\":\"error\",\"status\":\"INVALID_LINE\"}");
      else if (used) {
        while (used && line[used-1]==' ') --used;
        line[used] = 0;
        if (used) command(line);
      }
      used = 0;
    } else if (ch == ' ' && !used) continue;
    else if (used >= 31 || ch < 32 || ch > 126) used = 32;
    else line[used++] = char(toupper(ch));
  }
}

void setup() {
  Serial.begin(115200);
  Wire.begin(21,22,100000);
  Wire.setTimeOut(100);
  radio.begin("SH-TEMP-001");
  wifi.begin("SH-TEMP-001", publish);
  delay(300);
  reportState();
}

void loop() {
  pollPort(Serial, usbLine, usbUsed);
  if (radio.hasClient()) pollPort(radio, btLine, btUsed);
  else btUsed = 0;
  wifi.loop(command);
  if (streaming && millis() - lastSample >= 1000UL) {
    lastSample = millis();
    measure();
  }
  delay(2);
}
