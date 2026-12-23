// Seeed MR60BHA2 kit: radar breathing and heart rate, sent as AIOTA scalar frames over USB serial.
// Flash the kit's XIAO ESP32C6. UNVERIFIED: check the library API against the version you install.
#include <Arduino.h>
#include <HardwareSerial.h>
#include <Seeed_Arduino_mmWave.h>
#include <aiota_sampler.h>

#ifndef dtostrf
#include <stdlib_noniso.h>
#endif

HardwareSerial radarSerial(0);
SEEED_MR60BHA2 radar;
AiotaFrame frame(Serial);
unsigned long sequence = 0;

void setup() {
  Serial.begin(115200);
  radar.begin(&radarSerial);
}

void loop() {
  if (!radar.update(100)) return;
  float value;
  if (radar.getBreathRate(value))
    sendScalar(frame, "node-001", "RADAR", sequence++, "respiration_rate", value, "br/min", value > 0);
  if (radar.getHeartRate(value))
    sendScalar(frame, "node-001", "RADAR", sequence++, "heart_rate", value, "bpm", value > 0);
}
