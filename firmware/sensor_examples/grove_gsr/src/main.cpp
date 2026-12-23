// Seeed Grove GSR, 10 Hz. Wiring: VCC -> 5V, GND -> GND, SIG -> A1.
// Conversion to resistance uses Seeed's formula and needs YOUR no-finger reading in CALIBRATION.
// Leave CALIBRATION at 0 to report raw ADC counts instead of a physical unit.
#include <Arduino.h>
#include <aiota_sampler.h>

const int CALIBRATION = 0;  // ADC reading with nothing on the electrodes (about 512 when adjusted)
AiotaFrame frame(Serial);
unsigned long nextSample = 0, sequence = 0;

void setup() { Serial.begin(115200); }

void loop() {
  if (static_cast<long>(millis() - nextSample) < 0) return;
  nextSample += 100;
  const int raw = analogRead(A1);
  if (CALIBRATION > 0 && raw < CALIBRATION) {
    const float ohms = ((1024.0 + 2.0 * raw) * 10000.0) / (CALIBRATION - raw);
    sendScalar(frame, "node-001", "GSR", sequence++, "gsr", 1e6 / ohms, "uS", true);
  } else {
    sendScalar(frame, "node-001", "GSR", sequence++, "gsr_raw", raw, "adc", CALIBRATION == 0);
  }
}
