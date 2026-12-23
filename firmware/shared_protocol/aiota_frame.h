// Serial frames between sensor nodes and the gateway/server. See README.md.
#pragma once
#include <Arduino.h>

#define AIOTA_FW_VERSION "0.1.0"

class AiotaFrame {
 public:
  explicit AiotaFrame(Stream &out) : out_(out) {}

  void begin(const char *type) { sum_ = 0; out_.write('$'); add(type); }
  void add(const char *s) { while (*s) put(*s++); }
  void field(const char *s) { put(','); add(s); }
  void field(unsigned long v) { char b[12]; ultoa(v, b, 10); field(b); }
  void number(float v, uint8_t decimals) { char b[20]; dtostrf(v, 1, decimals, b); add(b); }
  void separator(char c) { put(c); }
  void end() {
    out_.write('*');
    if (sum_ < 16) out_.write('0');
    out_.print(sum_, HEX);
    out_.write('\n');
  }

 private:
  void put(char c) { sum_ ^= static_cast<uint8_t>(c); out_.write(c); }
  Stream &out_;
  uint8_t sum_ = 0;
};
