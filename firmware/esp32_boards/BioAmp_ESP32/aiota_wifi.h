// SMART HEALTH IoT — optional Wi-Fi link (TCP), shared by the four ESP32 sketches.
// Serves the same newline JSON as USB/Bluetooth on WIFI_PORT and accepts the same commands.
// Enabled only when wifi_secrets.h exists next to the sketch (copy wifi_secrets.example.h).
// One client at a time. Use only on a trusted lab network; set WIFI_TOKEN to require "AUTH <token>".
// Educational raw data only. Never attach electrodes while a USB cable or charger is connected.
#pragma once
#include <Arduino.h>
#include <ctype.h>
#include <string.h>

#if __has_include("wifi_secrets.h")
#include "wifi_secrets.h"
#define AIOTA_WIFI_ENABLED 1
#include <ESPmDNS.h>
#include <WiFi.h>
#else
#define AIOTA_WIFI_ENABLED 0
#endif

#ifndef WIFI_PORT
#define WIFI_PORT 3333
#endif
#ifndef WIFI_TOKEN
#define WIFI_TOKEN ""
#endif

class AiotaWifi {
 public:
  typedef void (*Handler)(char *command);
  typedef void (*Announce)(const char *json);

  void begin(const char *deviceId, Announce announce) {
#if AIOTA_WIFI_ENABLED
    announce_ = announce;
    size_t i = 0;
    for (; deviceId[i] && i < sizeof(host_) - 1; ++i) host_[i] = (char)tolower((unsigned char)deviceId[i]);
    host_[i] = 0;
    strncpy(id_, deviceId, sizeof(id_) - 1);
    WiFi.mode(WIFI_STA);
    WiFi.setSleep(false);
    WiFi.setHostname(host_);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    server_.begin();
    server_.setNoDelay(true);
#else
    (void)deviceId;
    (void)announce;
#endif
  }

  // Call every loop(). Never blocks waiting for the network.
  void loop(Handler handler) {
#if AIOTA_WIFI_ENABLED
    const bool up = WiFi.status() == WL_CONNECTED;
    if (up && !wasUp_) {
      MDNS.begin(host_);
      MDNS.addService("aiota", "tcp", WIFI_PORT);
      char json[200];
      snprintf(json, sizeof(json),
               "{\"type\":\"wifi\",\"device_id\":\"%s\",\"ip\":\"%s\",\"port\":%u,\"hostname\":\"%s.local\",\"token_required\":%s}",
               id_, WiFi.localIP().toString().c_str(), (unsigned)WIFI_PORT, host_, strlen(WIFI_TOKEN) ? "true" : "false");
      if (announce_) announce_(json);
    }
    if (!up && wasUp_) drop();
    if (!up && millis() - lastRetry_ > 10000UL) {
      lastRetry_ = millis();
      WiFi.reconnect();
    }
    wasUp_ = up;
    if (!up) return;
    if (server_.hasClient()) {
      WiFiClient next = server_.available();
      if (client_ && client_.connected()) {
        next.print("{\"type\":\"error\",\"message\":\"WIFI_BUSY\"}\n");
        next.stop();
      } else {
        client_ = next;
        client_.setNoDelay(true);
        authed_ = strlen(WIFI_TOKEN) == 0;
        len_ = 0;
      }
    }
    if (client_ && !client_.connected()) drop();
    for (int i = 0; i < 64 && client_ && client_.available(); ++i) {
      int c = client_.read();
      if (c < 0) break;
      if (c == '\r' || c == '\n') {
        if (len_) {
          line_[len_] = 0;
          handleLine(handler);
        }
        len_ = 0;
      } else if (c >= 32 && c <= 126 && len_ < sizeof(line_) - 1) {
        line_[len_++] = (char)c;
      }
    }
#else
    (void)handler;
#endif
  }

  bool connected() {
#if AIOTA_WIFI_ENABLED
    return client_ && client_.connected() && authed_;
#else
    return false;
#endif
  }

  void println(const char *line) {
#if AIOTA_WIFI_ENABLED
    if (connected()) {
      client_.print(line);
      client_.print('\n');
    }
#else
    (void)line;
#endif
  }

  void write(const uint8_t *data, size_t n) {
#if AIOTA_WIFI_ENABLED
    if (connected()) client_.write(data, n);
#else
    (void)data;
    (void)n;
#endif
  }

 private:
#if AIOTA_WIFI_ENABLED
  void drop() {
    if (client_) client_.stop();
    authed_ = false;
    len_ = 0;
  }

  void handleLine(Handler handler) {
    const bool isAuth = !strncmp(line_, "AUTH ", 5) || !strncmp(line_, "auth ", 5);
    if (!authed_) {
      if (isAuth && !strcmp(line_ + 5, WIFI_TOKEN)) {
        authed_ = true;
        client_.print("{\"type\":\"ack\",\"command\":\"AUTH\",\"ok\":true}\n");
      } else {
        client_.print("{\"type\":\"error\",\"message\":\"AUTH_REQUIRED\"}\n");
        drop();
      }
      return;
    }
    if (isAuth) return;  // no token configured: ignore an AUTH line
    for (char *p = line_; *p; ++p) *p = (char)toupper((unsigned char)*p);
    if (handler) handler(line_);
  }

  WiFiServer server_{WIFI_PORT};
  WiFiClient client_;
  Announce announce_ = nullptr;
  char host_[32] = {};
  char id_[32] = {};
  char line_[48] = {};
  size_t len_ = 0;
  bool authed_ = false;
  bool wasUp_ = false;
  uint32_t lastRetry_ = 0;
#endif
};
