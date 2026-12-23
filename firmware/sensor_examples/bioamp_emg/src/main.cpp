// BioAmp EXG Pill, EMG placement, 500 Hz raw ADC counts.
// Wiring: sensor VCC -> Mega 5V, GND -> GND, output -> A0. Power off while wiring.
// Normalise amplitudes per subject; counts are not microvolts.
// SAFETY: never attach electrodes to a person without verified, rated isolation from mains.
#include <Arduino.h>
#include <aiota_sampler.h>

AnalogSampler<25> sampler(Serial, "node-001", "EMG", A0, 500);

void setup() {
  Serial.begin(115200);
  sampler.begin();
}

void loop() { sampler.poll(); }
