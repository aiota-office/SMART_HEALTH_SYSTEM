// DFRobot Gravity MAX30102 heart rate and oximeter. VERIFY the delivered board is the SEN0344 class:
// its on-board MCU computes SpO2 and heart rate; it is NOT register-compatible with a bare MAX30102
// and gives no raw PPG waveform. Wiring (I2C): VCC -> 5V, GND -> GND, SDA -> D20, SCL -> D21.
#include <Arduino.h>
#include <DFRobot_BloodOxygen_S.h>
#include <aiota_sampler.h>

DFRobot_BloodOxygen_S_I2C sensor(&Wire, 0x57);
AiotaFrame frame(Serial);
unsigned long nextSample = 0, sequence = 0;
bool ready = false;

void setup() {
  Serial.begin(115200);
}

void loop() {
  if (static_cast<long>(millis() - nextSample) < 0) return;
  nextSample += 4000;  // the module updates about every 4 seconds
  if (!ready) {
    ready = sensor.begin();
    if (!ready) return;
    sensor.sensorStartCollect();
  }
  sensor.getHeartbeatSPO2();
  const int spo2 = sensor._sHeartbeatSPO2.SPO2;
  const int rate = sensor._sHeartbeatSPO2.Heartbeat;
  sendScalar(frame, "node-001", "SPO2", sequence++, "spo2", spo2, "%", spo2 > 0);
  sendScalar(frame, "node-001", "HR", sequence++, "heart_rate", rate, "bpm", rate > 0);
}
