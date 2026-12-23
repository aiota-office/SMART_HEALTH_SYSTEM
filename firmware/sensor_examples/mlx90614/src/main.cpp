// DFRobot Gravity MLX90614-DCC, read over I2C. Wiring: VCC -> 5V, GND -> GND, SDA -> D20, SCL -> D21.
// Surface temperature only; this is not core body temperature.
#include <Arduino.h>
#include <Wire.h>
#include <aiota_sampler.h>

const uint8_t ADDRESS = 0x5A;
const uint8_t REG_OBJECT = 0x07;
AiotaFrame frame(Serial);
unsigned long nextSample = 0, sequence = 0;

bool readObject(float &celsius) {
  Wire.beginTransmission(ADDRESS);
  Wire.write(REG_OBJECT);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(ADDRESS, static_cast<uint8_t>(3)) != 3) return false;
  const uint16_t low = Wire.read();
  const uint16_t high = Wire.read();
  Wire.read();  // PEC byte, not checked
  const uint16_t raw = low | (high << 8);
  if (raw & 0x8000) return false;  // sensor error flag
  celsius = raw * 0.02f - 273.15f;
  return true;
}

void setup() {
  Serial.begin(115200);
  Wire.begin();
  Wire.setWireTimeout(3000, true);  // a stuck bus must not hang the node
}

void loop() {
  if (static_cast<long>(millis() - nextSample) < 0) return;
  nextSample += 500;
  float celsius = 0;
  const bool ok = readObject(celsius);
  sendScalar(frame, "node-001", "TEMP", sequence++, "temperature", celsius, "degC", ok);
}
