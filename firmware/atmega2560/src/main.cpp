// AIOTA ATmega2560 sensor node: nonblocking acquisition, heartbeat and watchdog recovery.
#include <Arduino.h>
#include <Wire.h>
#include <avr/wdt.h>
#include <aiota_sampler.h>
#include "config.h"

AiotaFrame frame(UPLINK);
#if ENABLE_WAVEFORM
AnalogSampler<25> sampler(UPLINK, DEVICE_ID, WAVE_TYPE, WAVE_PIN, WAVE_RATE_HZ);
#endif
unsigned long nextSlow = 0, sequence = 0;

void event(const char *level, const char *message) {
  frame.begin("AE1");
  frame.field(DEVICE_ID);
  frame.field(level);
  frame.field(message);
  frame.end();
}

#if ENABLE_TEMPERATURE
void readTemperature() {
  Wire.beginTransmission(0x5A);
  Wire.write(0x07);
  bool ok = Wire.endTransmission(false) == 0 && Wire.requestFrom(0x5A, 3) == 3;
  float celsius = 0;
  if (ok) {
    uint16_t raw = Wire.read();
    raw |= static_cast<uint16_t>(Wire.read()) << 8;
    Wire.read();
    ok = !(raw & 0x8000);
    celsius = raw * 0.02f - 273.15f;
  }
  sendScalar(frame, DEVICE_ID, "TEMP", sequence++, "temperature", celsius, "degC", ok);
}
#endif

void setup() {
  wdt_disable();
  UPLINK.begin(UPLINK_BAUD);
  Wire.begin();
  Wire.setWireTimeout(3000, true);
  event("info", "boot firmware " AIOTA_FW_VERSION);
#if ENABLE_WAVEFORM
  sampler.begin();
#endif
  wdt_enable(WDTO_2S);
}

void loop() {
  wdt_reset();
#if ENABLE_WAVEFORM
  sampler.poll();
#endif
  if (static_cast<long>(millis() - nextSlow) >= 0) {
    nextSlow += 1000;
#if ENABLE_TEMPERATURE
    readTemperature();
#endif
    sendScalar(frame, DEVICE_ID, "HR", sequence++, "uptime", millis() / 1000.0, "s", true);
  }
}
