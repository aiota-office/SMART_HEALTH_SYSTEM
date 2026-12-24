// Original ESP32 Dev Module, Grove GSR powered from 3V3, SIG on GPIO34.
// Both terminals use CR or LF. A command from either controls the same stream.
// Direct connection. No external resistors. White wire unused.
// DIAG compares the two ADC ranges on the same input and restores wide mode.
// Use isolated battery power for body contact. Educational raw data only.
#include <Arduino.h>
#include <BluetoothSerial.h>
#include "aiota_wifi.h"  // optional Wi-Fi; enabled by wifi_secrets.h
#include <ctype.h>
#include <string.h>
#if !defined(CONFIG_IDF_TARGET_ESP32)
#error Select the original ESP32 Dev Module with Bluetooth Classic SPP.
#endif

BluetoothSerial SerialBT;
AiotaWifi wifi;
// Power OFF before rewiring. For LOOP25 disconnect all modules and electrodes.
// Connect ONLY GPIO25 to selected input with one jumper. USB command only.
// Power off and remove jumper before reconnecting Grove. PIN35 resets on reboot.
unsigned GSR_PIN = 34;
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

bool narrowRange = false;

void selectRange(bool narrow) {
  narrowRange = narrow;
  analogSetPinAttenuation(GSR_PIN, narrow ? ADC_0db : ADC_11db);
  delay(3);
  for (int i=0; i<4; i++) (void)analogRead(GSR_PIN);
}

unsigned probeMean(bool narrow) {
  selectRange(narrow);
  unsigned total = 0;
  for (int i=0; i<32; i++) {
    total += analogRead(GSR_PIN);
    delay(1);
  }
  return (total+16)/32;
}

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
    "{\"type\":\"status\",\"device_id\":\"%s\",\"gpio\":%u,\"attenuation_db\":%u,\"running\":%s,\"bluetooth_connected\":%s}",
    DEVICE, GSR_PIN, narrowRange ? 0u : 11u, active ? "true" : "false", SerialBT.hasClient() ? "true" : "false");
  sendJSON(line);
}

// Check response at two distinct DAC levels, then return to the first.
// Broad pass bands check tracking only, never calibration.
unsigned testLevel(uint8_t level) {
  dacWrite(25, level);
  delay(15);
  (void)analogRead(GSR_PIN);
  unsigned total = 0;
  for (int i=0; i<32; ++i) {
    total += analogRead(GSR_PIN);
    delay(1);
  }
  return (total+16)/32;
}

void executeCommand(const char *cmd, bool localUSB) {
  if (!strcmp(cmd,"LOOP25") || !strcmp(cmd,"PIN34") || !strcmp(cmd,"PIN35")) {
    if (active) {
      sendJSON("{\"type\":\"error\",\"message\":\"Send STOP first\"}");
      return;
    }
    if (strcmp(cmd,"LOOP25")) {
      GSR_PIN = !strcmp(cmd,"PIN35") ? 35 : 34;
      pinMode(GSR_PIN, INPUT);
      selectRange(false);
      reportStatus();
      return;
    }
    if (!localUSB) {
      sendJSON("{\"type\":\"error\",\"message\":\"LOOP25 requires USB and disconnected sensor\"}");
      return;
    }
    selectRange(false);
    unsigned a=testLevel(64), b=testLevel(176), c=testLevel(64);
    dacDisable(25);
    pinMode(25,INPUT);
    bool ok = a>350 && a<1700 && b>2050 && b<3800 &&
              b>a+900 && b>c+900 && c>350 && c<1700 &&
              (a>c ? a-c : c-a)<200;
    char msg[200];
    snprintf(msg,sizeof(msg),
      "{\"type\":\"loopback\",\"gpio\":%u,\"low1\":%u,\"high\":%u,\"low2\":%u,\"result\":\"%s\"}",
      GSR_PIN,a,b,c,ok ? "TRACKING_OK" : "NO_TRACKING");
    sendJSON(msg);
    return;
  }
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
  } else if (!strcmp(cmd,"DIAG") || !strcmp(cmd,"LOW") || !strcmp(cmd,"WIDE")) {
    if (active) {
      sendJSON("{\"type\":\"error\",\"message\":\"Send STOP first\"}");
      return;
    }
    if (!strcmp(cmd,"DIAG")) {
      unsigned wide = probeMean(false);
      unsigned low = probeMean(true);
      selectRange(false);
      const char *result = wide >= 4085 ? "HIGH_LIMIT" :
        wide > 10 ? "USE_WIDE" : low <= 10 ? "CHECK_POWER_SIG_GND" :
        low >= 4085 ? "RECHECK_INPUT" : "TRY_LOW";
      char line[220];
      snprintf(line, sizeof(line),
        "{\"type\":\"diagnostic\",\"gpio\":%u,\"adc_11db\":%u,\"adc_0db\":%u,\"result\":\"%s\",\"restored_db\":11}",
        GSR_PIN, wide, low, result);
      sendJSON(line);
    } else {
      selectRange(!strcmp(cmd,"LOW"));
      reportStatus();
    }
  } else if (!strcmp(cmd,"HELP")) {
    sendJSON("{\"type\":\"help\",\"commands\":[\"START\",\"STOP\",\"READ\",\"STATUS\",\"HELP\",\"DIAG\",\"LOW\",\"WIDE\",\"PIN34\",\"PIN35\",\"LOOP25 (USB only, disconnect sensor first)\"]}");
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
        executeCommand(buf.data, &buf == &usb);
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
  lastSample += (now-lastSample >= 8) ? (now-lastSample) : 4;
  unsigned raw = analogRead(GSR_PIN);
  sumADC += raw;
  sumMV += analogReadMilliVolts(GSR_PIN); // Separate conversion for voltage
  if (raw < lowADC) lowADC = raw;
  if (raw > highADC) highADC = raw;
  if (raw <= 10 || raw >= 4085) ++rails;
  if (++countADC < 50) return;
  // Do not present the ADC calibration floor as a measured signal.
  const unsigned minMV = narrowRange ? 100 : 150;
  const unsigned maxMV = narrowRange ? 950 : 3100;
  const char *state = highADC <= 10 ? "LOW_LIMIT" : lowADC >= 4085 ? "HIGH_LIMIT" :
      rails ? "CHECK_SATURATION" : sumMV < minMV*50 ? "BELOW_RANGE" :
      sumMV > maxMV*50 ? "ABOVE_RANGE" : "RAW_ACQUISITION";
  char voltage[24] = "null";
  if (!strcmp(state,"RAW_ACQUISITION"))
    snprintf(voltage,sizeof(voltage),"%.4f",sumMV/50000.0);
  char line[512];
  snprintf(line, sizeof(line),
    "{\"type\":\"measurement\",\"device_id\":\"%s\",\"sensor\":\"GROVE_GSR\","
    "\"gpio\":%u,\"sequence\":%lu,\"uptime_ms\":%lu,\"samples\":50,\"gsr_adc\":%.2f,"
    "\"adc_min\":%u,\"adc_max\":%u,\"adc_p2p\":%u,\"sensor_output_v\":%s,\"attenuation_db\":%u,"
    "\"rail_samples\":%u,\"status\":\"%s\",\"bluetooth_connected\":%s,"
    "\"calibration\":\"UNVALIDATED\",\"clinical_use\":false}",
    DEVICE, GSR_PIN, ++sequence, (unsigned long)now, sumADC/50.0, lowADC, highADC,
    highADC-lowADC, voltage, narrowRange ? 0u : 11u, rails, state,
    SerialBT.hasClient() ? "true" : "false");
  sendJSON(line);
  clearWindow();
  if (singleShot) active = singleShot = false;
}

void setup() {
  Serial.begin(115200);
  pinMode(GSR_PIN, INPUT);
  analogReadResolution(12);
  selectRange(false);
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
  wifi.loop([](char *cmd) { executeCommand(cmd, false); });
  if (linked) pollCommands(SerialBT, radio);
  sampleGSR();
  delay(1);
}
