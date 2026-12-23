// Seeed Grove EMG Detector, 500 Hz raw ADC counts.
// Wiring: sensor VCC -> Mega 5V, GND -> GND, output -> A0. Power off while wiring.
// The output rests at a mid-supply offset which the server removes.
// SAFETY: never attach electrodes to a person without verified, rated isolation from mains.
#include <Arduino.h>
#include <aiota_sampler.h>

AnalogSampler<25> sampler(Serial, "node-001", "EMG", A0, 500);

void setup() {
  Serial.begin(115200);
  sampler.begin();
}

void loop() { sampler.poll(); }
