// DFRobot Gravity analog heart rate (ECG) sensor, 250 Hz raw ADC counts.
// Wiring: sensor VCC -> Mega 5V, GND -> GND, output -> A0. Power off while wiring.
// The board has no ADC of its own: resolution is the Mega's 10 bits.
// SAFETY: never attach electrodes to a person without verified, rated isolation from mains.
#include <Arduino.h>
#include <aiota_sampler.h>

AnalogSampler<25> sampler(Serial, "node-001", "ECG", A0, 250);

void setup() {
  Serial.begin(115200);
  sampler.begin();
}

void loop() { sampler.poll(); }
