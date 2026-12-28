// Bench only. Use a simulator or test load. Keep electrodes off people.
// SH-EXG-001 | Original ESP32-WROOM, Arduino ESP32 3.x / 4.x.
// OUT -> 2k -> GPIO34 -> 1k -> GND. Raw counts, no calibration.
// Send one command per line. Set the physical montage before START.
#include <Arduino.h>
#include <BluetoothSerial.h>
#include <esp_arduino_version.h>
#include <esp_timer.h>
#include <atomic>
#include <ctype.h>
#include "aiota_wifi.h"  // AIOTA: optional Wi-Fi link (see aiota_wifi.h)
#if !defined(CONFIG_IDF_TARGET_ESP32) || !defined(CONFIG_BT_SPP_ENABLED)
#error Select ESP32 Dev Module for an original ESP32 with Bluetooth Classic SPP.
#endif

BluetoothSerial radio;
AiotaWifi wifi;
#ifndef EXG_DEVICE_ID
#define EXG_DEVICE_ID "SH-EXG-001"
#endif
const char *deviceName = EXG_DEVICE_ID;
const char *modes[] = {"NONE","ECG","EEG","EMG","EOG"};
const unsigned hz[] = {0,500,250,1000,250};
constexpr int adcPin = 34;
// Only the ESP timer task builds frames. The main loop formats and sends them.
// A new epoch discards any incomplete or late data from a previous START.
struct Frame {
  int64_t first, last;
  unsigned token, number, missed, drops;
  uint16_t samples[100];
};
Frame frame;
QueueHandle_t fifo;
esp_timer_handle_t clockHandle;
std::atomic<unsigned> active{0};
unsigned epoch = 0, modeIndex = 0;
bool btReady = false, ready = false, streaming = false, connectedBT = false;
char json[1200];

// Default ESP_TIMER_TASK dispatch, never interrupt context. Only the timer
// task reads GPIO34. Drop overdue callback bursts instead of duplicating data.
void sampleTick(void *) {
  static Frame pending{};
  static unsigned used = 0;
  static int64_t due = 0;
  const unsigned token = active.load();
  if (!token) return;
  const unsigned rate = hz[token & 7u];
  const int64_t step = 1000000 / rate;
  const int64_t now = esp_timer_get_time();
  if (pending.token != token) {
    pending = Frame{};
    pending.token = token;
    used = 0;
    due = now;
  }
  // Ignore catch-up callbacks for a time slot already sampled.
  const int64_t delta = now - due + step/2;
  if (delta < 0) return;
  const unsigned skipped = delta / step;
  pending.missed += skipped;
  due += (skipped + 1LL) * step;
  if (!used) pending.first = now;
  pending.last = now;
  pending.samples[used++] = analogRead(adcPin);
  if (used == rate/10) {
    used = 0;
    ++pending.number;
    if (xQueueSend(fifo,&pending,0) != pdTRUE) pending.drops += rate/10;
  }
}

void emitLine() {
  const size_t n=strlen(json);
  if (n+2>sizeof(json)) return;
  json[n]='\n';
  Serial.write((const uint8_t*)json,n+1);
  if (connectedBT) radio.write((const uint8_t*)json,n+1);
  wifi.write((const uint8_t*)json,n+1);
  json[n]=0;
}

// One JSON line from the Wi-Fi helper (its acks and status) to every link.
void sendText(const char *s) {
  Serial.println(s);
  if (connectedBT) radio.println(s);
  wifi.println(s);
}

void reply(const char *kind, const char *msg) {
  snprintf(json,sizeof(json),
    "{\"type\":\"%s\",\"device_id\":\"%s\",\"message\":\"%s\",\"mode\":\"%s\","
    "\"running\":%s,\"sample_rate_hz\":%u,\"gpio\":34,\"adc_bits\":12,"
    "\"bluetooth_ready\":%s,\"bluetooth_connected\":%s,\"sampler_ready\":%s}",
    kind,deviceName,msg,modes[modeIndex],streaming?"true":"false",hz[modeIndex],
    btReady?"true":"false",connectedBT?"true":"false",ready?"true":"false");
  emitLine();
}

void haltSampling() {
  active.store(0);
  if (streaming) esp_timer_stop(clockHandle);
  streaming = false;
  if (fifo) xQueueReset(fifo);
}

void executeLine(const char *cmd) {
  if (wifi.command(cmd)) return;
  for (unsigned i=1;i<=4;i++) {
    if (!strcmp(cmd,modes[i]) || (!strncmp(cmd,"MODE ",5) && !strcmp(cmd+5,modes[i]))) {
      haltSampling();
      modeIndex=i;
      reply("ack","MODE_SELECTED_SEND_START");
      return;
    }
  }
  if (!strcmp(cmd,"START")) {
    if (!ready) { reply("error","SAMPLER_UNAVAILABLE"); return; }
    if (!modeIndex) { reply("error","SELECT_MODE_FIRST"); return; }
    if (streaming) { reply("ack","ALREADY_RUNNING"); return; }
    haltSampling();
    epoch = ((epoch + 8u) & ~7u) | modeIndex;
    active.store(epoch);
    if (esp_timer_start_periodic(clockHandle,1000000 / hz[modeIndex]) != ESP_OK) {
      active.store(0);
      reply("error","TIMER_START_FAILED");
      return;
    }
    streaming = true;
    reply("ack","STARTED");
  } else if (!strcmp(cmd,"STOP")) {
    haltSampling();
    reply("ack","STOPPED");
  } else if (!strcmp(cmd,"STATUS")) reply("status","STATUS");
  else if (!strcmp(cmd,"HELP")) reply("help","ECG EEG EMG EOG START STOP STATUS HELP");
  else reply("error","UNKNOWN_COMMAND");
}

class InputLine {
  char buf[40];
  unsigned len = 0;
  bool bad = false;
public:
  void clear() { len=0; bad=false; }
  void poll(Stream &port) {
    for (int i=0; i<64 && port.available(); i++) {
      int c=port.read();
      if (c<0) break;
      if (c=='\r' || c=='\n') {
        while (len && buf[len-1]==' ') --len;
        buf[len]=0;
        if (bad) reply("error","BAD_LINE");
        else if (len) executeLine(buf);
        clear();
      } else if (c==' ' && !len) continue;
      else if (c<32 || c>126 || len>=sizeof(buf)-1) bad=true;
      else buf[len++]=toupper(c);
    }
  }
};
InputLine usbInput, btInput;

void sendFrame() {
  int lo=4095, hi=0;
  const unsigned countInFrame=hz[modeIndex]/10;
  const uint16_t *values=frame.samples;
  unsigned rails=0, zeros=0;
  for (unsigned i=0;i<countInFrame;i++) {
    int v=values[i];
    if (v<lo) lo=v;
    if (v>hi) hi=v;
    if (!v) ++zeros;
    if (v<=5 || v>=4090) rails++;
  }
  int pos=snprintf(json,sizeof(json),
    "{\"type\":\"measurement\",\"device_id\":\"%s\",\"mode\":\"%s\",\"sequence\":%u,"
    "\"timestamp_us\":%lld,\"sample_rate_hz\":%u,\"sample_count\":%u,"
    "\"adc_min\":%d,\"adc_max\":%d,\"adc_p2p\":%d,\"rail_samples\":%u,"
    "\"gpio\":34,\"zero_samples\":%u,\"span_us\":%lld,"
    "\"missed_samples_est\":%u,\"queue_drops\":%u,\"calibration\":\"UNVALIDATED\","
    "\"clinical_use\":false,\"samples\":[",
    deviceName,modes[modeIndex],frame.number,(long long)frame.first,hz[modeIndex],
    countInFrame,lo,hi,hi-lo,rails,zeros,(long long)(frame.last-frame.first),
    frame.missed,frame.drops);
  // One bounded buffer, no per-sample printf or dynamic String.
  if (pos<0 || size_t(pos)+5*countInFrame+4>sizeof(json)) {
    reply("error","FRAME_TOO_LONG");
    return;
  }
  char *p=json+pos;
  for (unsigned i=0;i<countInFrame;++i) {
    if (i) *p++=',';
    unsigned n=values[i]; // 12-bit, at most four digits
    if (n>=1000) *p++='0'+n/1000;
    if (n>=100) *p++='0'+n/100%10;
    if (n>=10) *p++='0'+n/10%10;
    *p++='0'+n%10;
  }
  strcpy(p,"]}");
  emitLine();
}

void setup() {
  Serial.setTxBufferSize(2048);
  Serial.begin(115200);
  analogReadResolution(12);
  analogSetPinAttenuation(adcPin,ADC_11db);
  analogRead(adcPin);
#if ESP_ARDUINO_VERSION_MAJOR >= 4
  radio.begin(deviceName);
  btReady=static_cast<bool>(radio);
#else
  btReady=radio.begin(deviceName);
#endif
  wifi.begin(deviceName, sendText);
  fifo=xQueueCreate(8,sizeof(Frame));
  esp_timer_create_args_t args={};
  args.callback=sampleTick;
  args.name="exg";
  args.skip_unhandled_events=true;
  ready=fifo && esp_timer_create(&args,&clockHandle)==ESP_OK;
  reply("status","BOOT");
}

void loop() {
  bool link=btReady && radio.hasClient();
  if (link!=connectedBT) {
    connectedBT=link;
    btInput.clear();
    if (!link) haltSampling();
    reply("status",link?"BT_CONNECTED":"BT_DISCONNECTED_STOPPED");
  }
  usbInput.poll(Serial);
  if (link) btInput.poll(radio);
  wifi.loop(executeLine);
  if (streaming && xQueueReceive(fifo,&frame,0)==pdTRUE && frame.token==epoch)
    sendFrame();
  delay(1);
}
