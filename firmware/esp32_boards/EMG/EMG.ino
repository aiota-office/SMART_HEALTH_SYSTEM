// Grove EMG Detector | original ESP32-WROOM | Arduino ESP32
// SIG -> GPIO35, VCC -> 3V3, GND -> GND, white unused.
// Disconnect electrodes before USB upload. Use standalone battery power
// with no charger or computer cable during body-connected experiments.
// Educational signal acquisition only. Commands end with CR or LF.
// TEST is only for a disconnected sensor with the 1k/2k divider installed.

#include <Arduino.h>
#include <BluetoothSerial.h>
#include "aiota_wifi.h"  // optional Wi-Fi; enabled by wifi_secrets.h
#include <math.h>
#include <ctype.h>
#include <string.h>

#if !defined(CONFIG_BT_SPP_ENABLED)
#error "Choose ESP32 Dev Module with Classic Bluetooth SPP support."
#endif

BluetoothSerial SerialBT;
AiotaWifi wifi;
constexpr int EMG_PIN = 35;
constexpr int N = 100;
bool streaming = false, testing = false;
unsigned long seqNo = 0, lastWindow = 0;
int completed = 0, passed = 0;
char usbLine[32] = {}, btLine[32] = {};
size_t usbLen = 0, btLen = 0;

const char* flagText(bool value) {
  return value ? "true" : "false";
}

void publishLine(const char* line) {
  Serial.println(line);
  if (SerialBT.hasClient()) SerialBT.println(line);
  wifi.println(line);
}

void reportState(const char* event) {
  char msg[320];
  snprintf(msg, sizeof(msg),
    R"({"type":"status","device_id":"SH-EMG-001","firmware":"4.1","event":"%s","gpio":35,"running":%s,"test_mode":%s,"bluetooth_connected":%s,"sequence":%lu})",
    event, flagText(streaming), flagText(testing), flagText(SerialBT.hasClient()), seqNo);
  publishLine(msg);
}

void readWindow() {
  int lo = 4095, hi = 0, rails = 0;
  double mean = 0, m2 = 0, mv = 0;
  unsigned long t0 = micros();
  for (int i = 0; i < N; ++i) {
    int x = analogRead(EMG_PIN);
    // Calibrated voltage uses a separate ADC conversion.
    mv += analogReadMilliVolts(EMG_PIN);
    if (x < lo) lo = x;
    if (x > hi) hi = x;
    if (x <= 20 || x >= 4075) ++rails;
    double delta = x - mean;
    mean += delta / (i + 1);
    m2 += delta * (x - mean);
    delayMicroseconds(1000);
  }
  unsigned long elapsed = micros() - t0;
  double volts = mv / (1000.0 * N);
  const char* quality = "RAW_ACQUISITION";
  if (rails) quality = "ADC_NEAR_RAIL";
  else if (testing) {
    if (volts >= 2.05 && volts <= 2.35) {
      ++passed;
      quality = "RESISTOR_TEST_PASS";
    } else quality = "RESISTOR_TEST_FAIL";
  } else if (volts < 0.30) quality = "LOW_INPUT_VOLTAGE";
  else if (volts > 3.00) quality = "HIGH_INPUT_VOLTAGE";

  char msg[768];
  snprintf(msg, sizeof(msg),
    R"({"type":"measurement","device_id":"SH-EMG-001","firmware":"4.1","mode":"%s","sequence":%lu,"uptime_ms":%lu,"gpio":35,)"
    R"("measurements":{"adc_avg":%.2f,"adc_min":%d,"adc_max":%d,"adc_p2p":%d,"ac_rms_adc":%.2f,"input_voltage_v":%.4f},)"
    R"("samples":%d,"rail_samples":%d,"window_sampling_hz":%.1f,"bluetooth_connected":%s,"status":"%s","measurement_valid":false,"calibration":"UNVALIDATED","clinical_use":false})",
    testing ? "RESISTOR_TEST" : "RAW_ADC", ++seqNo, (unsigned long)millis(),
    mean, lo, hi, hi-lo, sqrt(m2/N), volts, N, rails,
    elapsed ? N*1000000.0/elapsed : 0.0, flagText(SerialBT.hasClient()), quality);
  publishLine(msg);
}

void handleLine(const char* cmd) {
  if (!strcmp(cmd,"STOP") || !strcmp(cmd,"X")) {
    streaming = testing = false;
    reportState("STOPPED");
  } else if (!strcmp(cmd,"RESET")) {
    streaming = testing = false;
    seqNo = completed = passed = 0;
    reportState("COUNTERS_RESET");
  } else if (!strcmp(cmd,"HELP")) {
    publishLine(R"({"commands":["STATUS","READ","START","STOP","RESET","HELP","TEST"],"TEST":"resistor divider only"})");
  } else if (!strcmp(cmd,"STATUS")) {
    reportState("STATUS");
  } else if (testing) {
    publishLine(R"({"error":"TEST_IN_PROGRESS"})");
  } else if (!strcmp(cmd,"READ") || !strcmp(cmd,"R")) {
    readWindow();
  } else if (!strcmp(cmd,"START") || !strcmp(cmd,"S")) {
    streaming = true;
    lastWindow = millis() - 250UL;
    reportState("STARTED");
  } else if (!strcmp(cmd,"TEST") || !strcmp(cmd,"T")) {
    streaming = testing = true;
    completed = passed = 0;
    lastWindow = millis();
    reportState("RESISTOR_TEST_STARTED");
  } else publishLine(R"({"error":"INVALID_COMMAND"})");
}

void pollPort(Stream &port, char* line, size_t &len) {
  while (port.available()) {
    int c = port.read();
    if (c < 0) break;
    if (c == '\r' || c == '\n') {
      if (len > 31) publishLine(R"({"error":"COMMAND_TOO_LONG"})");
      else if (len) {
        line[len] = 0;
        handleLine(line);
      }
      len = 0;
    } else if (c != ' ' && c != '\t') {
      if (len < 31) line[len++] = (char)toupper((unsigned char)c);
      else len = 32;
    }
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(EMG_PIN, INPUT);
  analogReadResolution(12);
  analogSetPinAttenuation(EMG_PIN, ADC_11db);
  SerialBT.begin("SH-EMG-001");
  wifi.begin("SH-EMG-001", publishLine);
  reportState("READY");
}

void loop() {
  pollPort(Serial, usbLine, usbLen);
  wifi.loop([](char *cmd) { handleLine(cmd); });
  if (SerialBT.hasClient()) pollPort(SerialBT, btLine, btLen);
  else btLen = 0;
  unsigned long now = millis();
  if (streaming && now - lastWindow >= (testing ? 1000UL : 250UL)) {
    lastWindow = now;
    readWindow();
    if (testing && ++completed == 10) {
      streaming = testing = false;
      char summary[160];
      snprintf(summary, sizeof(summary),
        R"({"type":"test_summary","total_tests":10,"passed":%d,"failed":%d,"result":"%s"})",
        passed, 10-passed, passed == 10 ? "PASS" : "REVIEW_REQUIRED");
      publishLine(summary);
    }
  }
  delay(2);
}
