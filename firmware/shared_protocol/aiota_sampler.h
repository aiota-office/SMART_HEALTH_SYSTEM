// Nonblocking fixed-rate analog sampling that emits $AW1 waveform batches (raw ADC counts).
#pragma once
#include <Arduino.h>
#include "aiota_frame.h"

template <uint8_t BATCH>
class AnalogSampler {
 public:
  AnalogSampler(Stream &out, const char *device, const char *type, uint8_t pin, uint16_t rate)
      : frame_(out), device_(device), type_(type), pin_(pin), rate_(rate), period_(1000000UL / rate) {}

  void begin() { next_ = micros(); }

  // Call as often as possible from loop().
  void poll() {
    const uint32_t now = micros();
    if (static_cast<int32_t>(now - next_) < 0) return;
    next_ += period_;
    if (static_cast<int32_t>(now - next_) > static_cast<int32_t>(period_ * 4)) next_ = now + period_;  // overrun
    buffer_[count_++] = analogRead(pin_);
    if (count_ == BATCH) send();
  }

 private:
  void send() {
    frame_.begin("AW1");
    frame_.field(device_);
    frame_.field(type_);
    frame_.field(sequence_++);
    frame_.field(millis());
    frame_.field(static_cast<unsigned long>(rate_));
    frame_.field("adc");
    frame_.separator(',');
    for (uint8_t i = 0; i < BATCH; i++) {
      if (i) frame_.separator(';');
      frame_.number(buffer_[i], 0);
    }
    frame_.end();
    count_ = 0;
  }

  AiotaFrame frame_;
  const char *device_, *type_;
  uint8_t pin_, count_ = 0;
  uint16_t rate_;
  uint32_t period_, next_ = 0, sequence_ = 0;
  uint16_t buffer_[BATCH];
};

inline void sendScalar(AiotaFrame &f, const char *device, const char *type, unsigned long seq, const char *key,
                       float value, const char *unit, bool valid) {
  f.begin("AS1");
  f.field(device);
  f.field(type);
  f.field(seq);
  f.field(millis());
  f.field(key);
  f.separator(',');
  f.number(value, 2);
  f.field(unit);
  f.field(valid ? "valid" : "invalid");
  f.end();
}
