// BioAmp EXG Pill, EOG placement, 100 Hz raw ADC counts.
// Wiring: sensor VCC -> Mega 5V, GND -> GND, output -> A0. Power off while wiring.
// 0.5-4.5 Hz filtering is applied in software on the server.
// SAFETY: never attach electrodes to a person without verified, rated isolation from mains.
#include <Arduino.h>
#include <aiota_sampler.h>

AnalogSampler<25> sampler(Serial, "node-001", "EOG", A0, 100);

void setup() {
  Serial.begin(115200);
  sampler.begin();
}

void loop() { sampler.poll(); }
