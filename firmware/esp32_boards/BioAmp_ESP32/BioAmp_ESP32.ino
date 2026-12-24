/*
  SMART HEALTH IoT
  BioAmp EXG Pill - ESP32 GPIO34

  Supported modes:
  ECG - 500 Hz
  EEG - 250 Hz
  EMG - 1000 Hz
  EOG - 250 Hz

  Commands:
  ECG, EEG, EMG, EOG
  START, STOP, STATUS, HELP

  Voltage divider:
  BioAmp OUT -> 2k resistor -> GPIO34
  GPIO34 -> 1k resistor -> GND

  Educational use only.
  Raw ADC acquisition, uncalibrated.
*/

#include <Arduino.h>
#include <BluetoothSerial.h>
#include "aiota_wifi.h"  // optional Wi-Fi; enabled by wifi_secrets.h
#include <esp_arduino_version.h>
#include <esp_timer.h>
#include <atomic>
#include <ctype.h>

#if !defined(CONFIG_IDF_TARGET_ESP32) || !defined(CONFIG_BT_SPP_ENABLED)
#error Select ESP32 Dev Module supporting Bluetooth Classic.
#endif

// =====================================================
// DEVICE CONFIGURATION
// =====================================================

BluetoothSerial radio;
AiotaWifi wifi;

const char *deviceName = "SH-EXG-001";

constexpr int adcPin = 34;

const char *modes[] = {
  "NONE",
  "ECG",
  "EEG",
  "EMG",
  "EOG"
};

const unsigned hz[] = {
  0,
  500,
  250,
  1000,
  250
};

// =====================================================
// DATA FRAME CONFIGURATION
// =====================================================

struct Frame {
  int64_t first;
  int64_t last;

  unsigned token;
  unsigned number;
  unsigned missed;
  unsigned drops;

  uint16_t samples[100];
};

Frame frame;

QueueHandle_t fifo;

esp_timer_handle_t clockHandle;

std::atomic<unsigned> active{0};

unsigned epoch = 0;
unsigned modeIndex = 0;

bool btReady = false;
bool ready = false;
bool streaming = false;
bool connectedBT = false;

char json[1200];

// =====================================================
// HIGH RESOLUTION ADC SAMPLING
// =====================================================

void sampleTick(void *) {

  static Frame pending{};

  static unsigned used = 0;

  static int64_t due = 0;

  const unsigned token = active.load();

  if (!token) {
    return;
  }

  const unsigned rate = hz[token & 7u];

  const int64_t step = 1000000 / rate;

  const int64_t now = esp_timer_get_time();

  // Reset acquisition buffer when mode changes

  if (pending.token != token) {

    pending = Frame{};

    pending.token = token;

    used = 0;

    due = now;
  }

  // Prevent duplicate samples during timer delays

  const int64_t delta = now - due + step / 2;

  if (delta < 0) {
    return;
  }

  const unsigned skipped = delta / step;

  pending.missed += skipped;

  due += (skipped + 1LL) * step;

  if (!used) {
    pending.first = now;
  }

  pending.last = now;

  // Read actual GPIO34 ADC value

  pending.samples[used++] = analogRead(adcPin);

  // Generate one frame every 100 milliseconds

  if (used == rate / 10) {

    used = 0;

    ++pending.number;

    if (xQueueSend(fifo, &pending, 0) != pdTRUE) {

      pending.drops += rate / 10;
    }
  }
}

// =====================================================
// SERIAL AND BLUETOOTH JSON TRANSMISSION
// =====================================================

void emitLine() {

  const size_t n = strlen(json);

  if (n + 2 > sizeof(json)) {
    return;
  }

  json[n] = '\n';

  // USB Serial output

  Serial.write(
    (const uint8_t *)json,
    n + 1
  );

  // Bluetooth output

  if (connectedBT) {

    radio.write(
      (const uint8_t *)json,
      n + 1
    );
  }

  // Wi-Fi output (when enabled and a client is connected)

  wifi.write(
    (const uint8_t *)json,
    n + 1
  );

  json[n] = 0;
}

// Sends a ready-made JSON line (used for the Wi-Fi address announcement)

void announceLine(const char *line) {

  Serial.println(line);

  if (connectedBT) {

    radio.println(line);
  }

  wifi.println(line);
}

// =====================================================
// JSON STATUS AND ACKNOWLEDGEMENT
// =====================================================

void reply(const char *kind, const char *msg) {

  snprintf(
    json,
    sizeof(json),

    "{"
    "\"type\":\"%s\","
    "\"device_id\":\"%s\","
    "\"message\":\"%s\","
    "\"mode\":\"%s\","
    "\"running\":%s,"
    "\"sample_rate_hz\":%u,"
    "\"gpio\":34,"
    "\"adc_bits\":12,"
    "\"bluetooth_ready\":%s,"
    "\"bluetooth_connected\":%s,"
    "\"sampler_ready\":%s"
    "}",

    kind,
    deviceName,
    msg,
    modes[modeIndex],

    streaming ? "true" : "false",

    hz[modeIndex],

    btReady ? "true" : "false",

    connectedBT ? "true" : "false",

    ready ? "true" : "false"
  );

  emitLine();
}

// =====================================================
// STOP ADC ACQUISITION
// =====================================================

void haltSampling() {

  active.store(0);

  if (streaming) {

    esp_timer_stop(clockHandle);
  }

  streaming = false;

  if (fifo) {

    xQueueReset(fifo);
  }
}

// =====================================================
// COMMAND PROCESSING
// =====================================================

void executeLine(const char *cmd) {

  // MODE SELECTION

  for (unsigned i = 1; i <= 4; i++) {

    if (
      !strcmp(cmd, modes[i]) ||

      (
        !strncmp(cmd, "MODE ", 5) &&
        !strcmp(cmd + 5, modes[i])
      )
    ) {

      haltSampling();

      modeIndex = i;

      reply(
        "ack",
        "MODE_SELECTED_SEND_START"
      );

      return;
    }
  }

  // START COMMAND

  if (!strcmp(cmd, "START")) {

    if (!ready) {

      reply(
        "error",
        "SAMPLER_UNAVAILABLE"
      );

      return;
    }

    if (!modeIndex) {

      reply(
        "error",
        "SELECT_MODE_FIRST"
      );

      return;
    }

    if (streaming) {

      reply(
        "ack",
        "ALREADY_RUNNING"
      );

      return;
    }

    haltSampling();

    epoch = ((epoch + 8u) & ~7u) | modeIndex;

    active.store(epoch);

    if (
      esp_timer_start_periodic(
        clockHandle,
        1000000 / hz[modeIndex]
      ) != ESP_OK
    ) {

      active.store(0);

      reply(
        "error",
        "TIMER_START_FAILED"
      );

      return;
    }

    streaming = true;

    reply(
      "ack",
      "STARTED"
    );
  }

  // STOP COMMAND

  else if (!strcmp(cmd, "STOP")) {

    haltSampling();

    reply(
      "ack",
      "STOPPED"
    );
  }

  // STATUS COMMAND

  else if (!strcmp(cmd, "STATUS")) {

    reply(
      "status",
      "STATUS"
    );
  }

  // HELP COMMAND

  else if (!strcmp(cmd, "HELP")) {

    reply(
      "help",
      "ECG EEG EMG EOG START STOP STATUS HELP"
    );
  }

  // INVALID COMMAND

  else {

    reply(
      "error",
      "UNKNOWN_COMMAND"
    );
  }
}

// =====================================================
// NON-BLOCKING COMMAND READER
// =====================================================

class InputLine {

  char buf[40];

  unsigned len = 0;

  bool bad = false;

public:

  void clear() {

    len = 0;

    bad = false;
  }

  void poll(Stream &port) {

    for (
      int i = 0;
      i < 64 && port.available();
      i++
    ) {

      int c = port.read();

      if (c < 0) {

        break;
      }

      if (c == '\r' || c == '\n') {

        while (len && buf[len - 1] == ' ') {

          --len;
        }

        buf[len] = 0;

        if (bad) {

          reply(
            "error",
            "BAD_LINE"
          );
        }

        else if (len) {

          executeLine(buf);
        }

        clear();
      }

      else if (c == ' ' && !len) {

        continue;
      }

      else if (
        c < 32 ||
        c > 126 ||
        len >= sizeof(buf) - 1
      ) {

        bad = true;
      }

      else {

        buf[len++] = toupper(c);
      }
    }
  }
};

InputLine usbInput;

InputLine btInput;

// =====================================================
// ADC ANALYSIS AND JSON GENERATION
// =====================================================

void sendFrame() {

  int lo = 4095;

  int hi = 0;

  const unsigned countInFrame =
    hz[modeIndex] / 10;

  const uint16_t *values =
    frame.samples;

  unsigned rails = 0;

  unsigned zeros = 0;

  // Calculate minimum ADC, maximum ADC,
  // zero samples and rail samples.

  for (
    unsigned i = 0;
    i < countInFrame;
    i++
  ) {

    int v = values[i];

    if (v < lo) {

      lo = v;
    }

    if (v > hi) {

      hi = v;
    }

    if (v == 0) {

      ++zeros;
    }

    if (v <= 5 || v >= 4090) {

      ++rails;
    }
  }

  // JSON measurement header

  int pos = snprintf(

    json,

    sizeof(json),

    "{"
    "\"type\":\"measurement\","
    "\"device_id\":\"%s\","
    "\"mode\":\"%s\","
    "\"sequence\":%u,"
    "\"timestamp_us\":%lld,"
    "\"sample_rate_hz\":%u,"
    "\"sample_count\":%u,"
    "\"adc_min\":%d,"
    "\"adc_max\":%d,"
    "\"adc_p2p\":%d,"
    "\"rail_samples\":%u,"
    "\"gpio\":34,"
    "\"zero_samples\":%u,"
    "\"span_us\":%lld,"
    "\"missed_samples_est\":%u,"
    "\"queue_drops\":%u,"
    "\"calibration\":\"UNVALIDATED\","
    "\"clinical_use\":false,"
    "\"samples\":[",

    deviceName,

    modes[modeIndex],

    frame.number,

    (long long)frame.first,

    hz[modeIndex],

    countInFrame,

    lo,

    hi,

    hi - lo,

    rails,

    zeros,

    (long long)(
      frame.last - frame.first
    ),

    frame.missed,

    frame.drops
  );

  // Protect JSON buffer

  if (
    pos < 0 ||
    size_t(pos) + 5 * countInFrame + 4 > sizeof(json)
  ) {

    reply(
      "error",
      "FRAME_TOO_LONG"
    );

    return;
  }

  // Optimised ADC sample conversion

  char *p = json + pos;

  for (
    unsigned i = 0;
    i < countInFrame;
    ++i
  ) {

    if (i) {

      *p++ = ',';
    }

    unsigned n = values[i];

    if (n >= 1000) {

      *p++ = '0' + n / 1000;
    }

    if (n >= 100) {

      *p++ = '0' + n / 100 % 10;
    }

    if (n >= 10) {

      *p++ = '0' + n / 10 % 10;
    }

    *p++ = '0' + n % 10;
  }

  strcpy(p, "]}");

  emitLine();
}

// =====================================================
// ESP32 INITIALISATION
// =====================================================

void setup() {

  // USB Serial configuration

  Serial.setTxBufferSize(2048);

  Serial.begin(115200);

  // GPIO34 ADC configuration

  analogReadResolution(12);

  analogSetPinAttenuation(
    adcPin,
    ADC_11db
  );

  // Initial ADC reading

  analogRead(adcPin);

  // Bluetooth initialisation
  // Supports ESP32 Arduino Core 3.x and 4.x APIs

#if ESP_ARDUINO_VERSION_MAJOR >= 4

  radio.begin(deviceName);

  btReady = static_cast<bool>(radio);

#else

  btReady = radio.begin(deviceName);

#endif

  // Optional Wi-Fi link

  wifi.begin(deviceName, announceLine);

  // Create acquisition queue

  fifo = xQueueCreate(
    8,
    sizeof(Frame)
  );

  // Configure high-resolution timer

  esp_timer_create_args_t args = {};

  args.callback = sampleTick;

  args.name = "exg";

  args.skip_unhandled_events = true;

  ready = fifo &&

          esp_timer_create(
            &args,
            &clockHandle
          ) == ESP_OK;

  // Initial JSON response

  reply(
    "status",
    "BOOT"
  );
}

// =====================================================
// MAIN PROGRAM LOOP
// =====================================================

void loop() {

  // Bluetooth connection monitoring

  bool link =
    btReady && radio.hasClient();

  if (link != connectedBT) {

    connectedBT = link;

    btInput.clear();

    if (!link) {

      haltSampling();
    }

    reply(

      "status",

      link
        ? "BT_CONNECTED"
        : "BT_DISCONNECTED_STOPPED"
    );
  }

  // Read USB Serial commands

  usbInput.poll(Serial);

  // Read Wi-Fi commands

  wifi.loop([](char *cmd) { executeLine(cmd); });

  // Read Bluetooth commands

  if (link) {

    btInput.poll(radio);
  }

  // Process acquired ADC samples

  if (

    streaming &&

    xQueueReceive(
      fifo,
      &frame,
      0
    ) == pdTRUE &&

    frame.token == epoch

  ) {

    sendFrame();
  }

  delay(1);
}