// DFRobot Gravity MLX90614-DCC -> newline-delimited JSON over USB serial (115200 bps).
// Samples at 4 Hz, keeps the last 20 readings, prints one averaged JSON line about every second.
// Wiring (I2C): VCC -> 5V, GND -> GND, SDA -> D20, SCL -> D21. Address 0x5A.
// Reports SKIN SURFACE temperature. It is not core body temperature.
#include <Arduino.h>
#include <Wire.h>

const uint8_t ADDRESS = 0x5A;
const uint8_t REG_AMBIENT = 0x06;
const uint8_t REG_OBJECT = 0x07;
const uint8_t BUFFER = 20;
const unsigned long SAMPLE_MS = 250;   // 4 Hz
const unsigned long OUTPUT_MS = 1000;  // ~1 Hz
const float STABLE_LIMIT_C = 0.30;     // max-min within the buffer
const unsigned long WARMUP_MS = 30000; // sensor and skin contact settling time

float surface[BUFFER];
uint8_t count = 0, head = 0;
float ambient = NAN;
unsigned long nextSample = 0, nextOutput = 0, startedAt = 0;

bool readRegister(uint8_t reg, float &celsius) {
  Wire.beginTransmission(ADDRESS);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(ADDRESS, static_cast<uint8_t>(3)) != 3) return false;
  const uint16_t low = Wire.read();
  const uint16_t high = Wire.read();
  Wire.read();  // PEC
  const uint16_t raw = low | (high << 8);
  if (raw & 0x8000) return false;  // error flag
  celsius = raw * 0.02f - 273.15f;
  return true;
}

void setup() {
  Serial.begin(115200);
  Wire.begin();
  Wire.setWireTimeout(3000, true);  // a stuck bus must not hang the board
  Serial.println(F("MLX90614 JSON thermometer starting (4 Hz sampling, 20-sample buffer)"));
  startedAt = millis();
}

void loop() {
  const unsigned long now = millis();
  if (static_cast<long>(now - nextSample) >= 0) {
    nextSample = now + SAMPLE_MS;
    float object, amb;
    if (readRegister(REG_OBJECT, object) && readRegister(REG_AMBIENT, amb)) {
      surface[head] = object;
      head = (head + 1) % BUFFER;
      if (count < BUFFER) count++;
      ambient = amb;
    } else {
      Serial.println(F("WARN: MLX90614 not responding on I2C 0x5A"));  // plain text: logged, not a reading
    }
  }
  if (static_cast<long>(now - nextOutput) >= 0) {
    nextOutput = now + OUTPUT_MS;
    if (count == 0 || isnan(ambient)) return;  // nothing valid yet: send nothing rather than invent a value
    float sum = 0, lo = surface[0], hi = surface[0];
    for (uint8_t i = 0; i < count; i++) {
      sum += surface[i];
      lo = min(lo, surface[i]);
      hi = max(hi, surface[i]);
    }
    const float mean = sum / count;
    // Round once so the printed fields stay mutually consistent.
    const float lo2 = round(lo * 100) / 100.0, hi2 = round(hi * 100) / 100.0, mean2 = round(mean * 100) / 100.0;
    Serial.print(F("{\"sensor\":\"MLX90614\",\"ambient_c\":"));
    Serial.print(ambient, 2);
    Serial.print(F(",\"surface_c\":"));
    Serial.print(mean2, 2);
    Serial.print(F(",\"surface_f\":"));
    Serial.print(mean2 * 1.8 + 32, 2);
    Serial.print(F(",\"minimum_c\":"));
    Serial.print(lo2, 2);
    Serial.print(F(",\"maximum_c\":"));
    Serial.print(hi2, 2);
    Serial.print(F(",\"variation_c\":"));
    Serial.print(hi2 - lo2, 2);
    Serial.print(F(",\"stable\":"));
    Serial.print(count == BUFFER && (hi2 - lo2) <= STABLE_LIMIT_C ? F("true") : F("false"));
    Serial.print(F(",\"warmed_up\":"));
    Serial.print(now - startedAt >= WARMUP_MS ? F("true") : F("false"));
    Serial.print(F(",\"samples\":"));
    Serial.print(count);
    Serial.println('}');
  }
}
