// Edit per node. Enable only the sensors that are actually wired.
#pragma once
#define DEVICE_ID "node-001"
#define UPLINK Serial        // USB to computer. Use Serial1 (TX1 = D18) to feed an ESP32 through a level shifter.
#define UPLINK_BAUD 115200
#define ENABLE_WAVEFORM 1    // one analog waveform channel
#define WAVE_TYPE "ECG"
#define WAVE_PIN A0
#define WAVE_RATE_HZ 250
#define ENABLE_TEMPERATURE 0 // MLX90614 on I2C
