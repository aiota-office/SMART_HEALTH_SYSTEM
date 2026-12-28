// SMART HEALTH IoT — optional Wi-Fi link (TCP), shared by every ESP32 sketch in this folder.
// Serves the same newline JSON as USB/Bluetooth on WIFI_PORT and accepts the same commands.
//
// Credentials live in the board's NVS, set over USB from the website (Firmware page → Wi-Fi setup) with short
// commands that fit every sketch's 31-character command limit, survive upper-casing and contain no spaces:
//   WIFI:BEGIN          start a new setup (clears the staged values)
//   WIFI:S:<hex>        append up to 11 bytes of the network name (SSID), hex encoded
//   WIFI:P:<hex>        append up to 11 bytes of the password, hex encoded
//   WIFI:T:<hex>        append up to 11 bytes of an optional AUTH token
//   WIFI:SAVE           check, store in NVS and connect
//   WIFI:CLEAR          forget the network and switch Wi-Fi off
//   WIFI:STATUS         report {"type":"wifi_status",...}
// WIFI commands are refused over the Wi-Fi link itself. A wifi_secrets.h next to the sketch (copy
// wifi_secrets.example.h) is used only when nothing is stored in NVS.
// Wi-Fi stays off until a network is configured. One TCP client at a time; use only on a trusted lab network.
// Educational raw data only. Never attach electrodes while a USB cable or charger is connected.
#pragma once
#include <Arduino.h>
#include <ESPmDNS.h>
#include <Preferences.h>
#include <WiFi.h>
#include <ctype.h>
#include <string.h>

#if __has_include("wifi_secrets.h")
#include "wifi_secrets.h"
#endif
#ifndef WIFI_PORT
#define WIFI_PORT 3333
#endif

class AiotaWifi {
 public:
  typedef void (*Handler)(const char *command);
  typedef void (*Send)(const char *json);

  // send: the sketch's function that writes one JSON line to USB and Bluetooth (and so to this link too).
  void begin(const char *deviceId, Send send) {
    send_ = send;
    size_t i = 0;
    for (; deviceId[i] && i < sizeof(host_) - 1; ++i) host_[i] = (char)tolower((unsigned char)deviceId[i]);
    host_[i] = 0;
    strncpy(id_, deviceId, sizeof(id_) - 1);
    load();
    if (ssid_[0]) start();
  }

  // Call every loop(). Never blocks waiting for the network.
  void loop(Handler handler) {
    if (!started_) return;
    const bool up = WiFi.status() == WL_CONNECTED;
    if (up && !wasUp_) {
      MDNS.begin(host_);
      MDNS.addService("aiota", "tcp", WIFI_PORT);
      char json[220];
      snprintf(json, sizeof(json),
               "{\"type\":\"wifi\",\"device_id\":\"%s\",\"ip\":\"%s\",\"port\":%u,\"hostname\":\"%s.local\",\"token_required\":%s}",
               id_, WiFi.localIP().toString().c_str(), (unsigned)WIFI_PORT, host_, token_[0] ? "true" : "false");
      emit(json);
    }
    if (!up && wasUp_) drop();
    if (!up && millis() - lastRetry_ > 10000UL) {
      lastRetry_ = millis();
      WiFi.reconnect();
    }
    wasUp_ = up;
    if (!up) return;
    if (server_.hasClient()) {
      WiFiClient next = server_.accept();
      if (client_ && client_.connected()) {
        next.print("{\"type\":\"error\",\"message\":\"WIFI_BUSY\"}\n");
        next.stop();
      } else {
        client_ = next;
        client_.setNoDelay(true);
        authed_ = token_[0] == 0;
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
  }

  // Call first in the sketch's command dispatcher (USB / Bluetooth). Returns true if it was a WIFI command.
  bool command(const char *cmd) {
    if (strncmp(cmd, "WIFI:", 5) != 0) return false;
    const char *arg = cmd + 5;
    if (!strcmp(arg, "BEGIN")) {
      memset(&stage_, 0, sizeof(stage_));
      stage_.open = true;
      ack("BEGIN", true, nullptr);
    } else if (!strncmp(arg, "S:", 2) || !strncmp(arg, "P:", 2) || !strncmp(arg, "T:", 2)) {
      if (!stage_.open) return ack("CHUNK", false, "SEND_WIFI_BEGIN_FIRST");
      char *dst = arg[0] == 'S' ? stage_.ssid : arg[0] == 'P' ? stage_.pass : stage_.token;
      const size_t cap = arg[0] == 'S' ? 32 : arg[0] == 'P' ? 64 : 48;
      if (!appendHex(dst, cap, arg + 2)) {
        stage_.open = false;
        return ack("CHUNK", false, "BAD_HEX_OR_TOO_LONG");
      }
      ack("CHUNK", true, nullptr);
    } else if (!strcmp(arg, "SAVE")) {
      const size_t s = strlen(stage_.ssid), p = strlen(stage_.pass);
      if (!stage_.open || s == 0) return ack("SAVE", false, "NO_SSID");
      if (p != 0 && (p < 8 || p > 63)) return ack("SAVE", false, "PASSWORD_LENGTH");
      Preferences nvs;
      nvs.begin("aiotawifi", false);
      nvs.putString("ssid", stage_.ssid);
      nvs.putString("pass", stage_.pass);
      nvs.putString("token", stage_.token);
      nvs.end();
      memset(&stage_, 0, sizeof(stage_));
      load();
      start();
      ack("SAVE", true, nullptr);
      report();
    } else if (!strcmp(arg, "CLEAR")) {
      Preferences nvs;
      nvs.begin("aiotawifi", false);
      nvs.clear();
      nvs.end();
      memset(&stage_, 0, sizeof(stage_));
      stop();
      load();
      ack("CLEAR", true, nullptr);
      report();
    } else if (!strcmp(arg, "STATUS")) {
      report();
    } else {
      ack("WIFI", false, "UNKNOWN_WIFI_COMMAND");
    }
    return true;
  }

  bool connected() { return started_ && client_ && client_.connected() && authed_; }

  void println(const char *line) {
    if (connected()) {
      client_.print(line);
      client_.print('\n');
    }
  }

  void write(const uint8_t *data, size_t n) {
    if (connected()) client_.write(data, n);
  }

 private:
  struct Stage {
    bool open;
    char ssid[33];
    char pass[65];
    char token[49];
  };

  void load() {
    memset(ssid_, 0, sizeof(ssid_));
    memset(pass_, 0, sizeof(pass_));
    memset(token_, 0, sizeof(token_));
    Preferences nvs;
    if (nvs.begin("aiotawifi", true)) {
      nvs.getString("ssid", ssid_, sizeof(ssid_));
      nvs.getString("pass", pass_, sizeof(pass_));
      nvs.getString("token", token_, sizeof(token_));
      nvs.end();
    }
#if defined(WIFI_SSID)
    if (!ssid_[0]) {
      strncpy(ssid_, WIFI_SSID, sizeof(ssid_) - 1);
      strncpy(pass_, WIFI_PASSWORD, sizeof(pass_) - 1);
#if defined(WIFI_TOKEN)
      strncpy(token_, WIFI_TOKEN, sizeof(token_) - 1);
#endif
    }
#endif
  }

  void start() {
    stop();
    WiFi.mode(WIFI_STA);
    WiFi.setSleep(false);
    WiFi.setHostname(host_);
    WiFi.begin(ssid_, pass_);
    server_.begin();
    server_.setNoDelay(true);
    started_ = true;
    lastRetry_ = millis();
  }

  void stop() {
    if (!started_) return;
    drop();
    server_.end();
    WiFi.disconnect(true);
    WiFi.mode(WIFI_OFF);
    started_ = wasUp_ = false;
  }

  void drop() {
    if (client_) client_.stop();
    authed_ = false;
    len_ = 0;
  }

  static int hexValue(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    c = (char)toupper((unsigned char)c);
    return c >= 'A' && c <= 'F' ? c - 'A' + 10 : -1;
  }

  static bool appendHex(char *dst, size_t cap, const char *hex) {
    const size_t n = strlen(hex), used = strlen(dst);
    if (n == 0 || n % 2 || n > 22 || used + n / 2 > cap) return false;
    for (size_t i = 0; i < n; i += 2) {
      const int hi = hexValue(hex[i]), lo = hexValue(hex[i + 1]);
      if (hi < 0 || lo < 0) return false;
      const char c = (char)(hi * 16 + lo);
      if (c == 0) return false;
      dst[used + i / 2] = c;
    }
    dst[used + n / 2] = 0;
    return true;
  }

  bool ack(const char *step, bool ok, const char *reason) {
    char json[200];
    snprintf(json, sizeof(json), "{\"type\":\"ack\",\"device_id\":\"%s\",\"command\":\"WIFI:%s\",\"ok\":%s%s%s%s}", id_, step,
             ok ? "true" : "false", reason ? ",\"error\":\"" : "", reason ? reason : "", reason ? "\"" : "");
    emit(json);
    return true;
  }

  void report() {
    char name[33] = {};  // printable copy for display only
    for (size_t i = 0; ssid_[i] && i < 32; ++i) name[i] = isalnum((unsigned char)ssid_[i]) || strchr(" -_.", ssid_[i]) ? ssid_[i] : '?';
    const bool up = started_ && WiFi.status() == WL_CONNECTED;
    char json[320];
    snprintf(json, sizeof(json),
             "{\"type\":\"wifi_status\",\"device_id\":\"%s\",\"configured\":%s,\"ssid\":\"%s\",\"connected\":%s,\"ip\":%s%s%s,"
             "\"port\":%u,\"token_required\":%s}",
             id_, ssid_[0] ? "true" : "false", name, up ? "true" : "false", up ? "\"" : "",
             up ? WiFi.localIP().toString().c_str() : "null", up ? "\"" : "", (unsigned)WIFI_PORT, token_[0] ? "true" : "false");
    emit(json);
  }

  void emit(const char *json) {
    if (send_) send_(json);
  }

  void handleLine(Handler handler) {
    const bool isAuth = !strncmp(line_, "AUTH ", 5) || !strncmp(line_, "auth ", 5);
    if (!authed_) {
      if (isAuth && !strcmp(line_ + 5, token_)) {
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
    if (!strncmp(line_, "WIFI", 4)) {  // credentials are never changed over the network
      client_.print("{\"type\":\"error\",\"message\":\"WIFI_SETUP_USB_ONLY\"}\n");
      return;
    }
    if (handler) handler(line_);
  }

  WiFiServer server_{WIFI_PORT};
  WiFiClient client_;
  Send send_ = nullptr;
  Stage stage_ = {};
  char host_[32] = {};
  char id_[32] = {};
  char ssid_[33] = {};
  char pass_[65] = {};
  char token_[49] = {};
  char line_[48] = {};
  size_t len_ = 0;
  bool started_ = false, authed_ = false, wasUp_ = false;
  uint32_t lastRetry_ = 0;
};
