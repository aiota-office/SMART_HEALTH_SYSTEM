// Optional: copy to wifi_secrets.h next to the sketch (that file is git-ignored) to build Wi-Fi credentials
// into the firmware. Usually not needed: set the network from the website instead (Firmware page → Wi-Fi setup),
// which stores it in the board's NVS. NVS settings take priority over this file.
#pragma once
#define WIFI_SSID "your-lab-network"
#define WIFI_PASSWORD "your-password"
#define WIFI_PORT 3333
// Optional: require "AUTH <token>" from the app (set the same value as AIOTA_WIFI_TOKEN on the server).
#define WIFI_TOKEN ""
