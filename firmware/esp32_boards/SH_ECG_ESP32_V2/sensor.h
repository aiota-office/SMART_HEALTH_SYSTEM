// Bench only. Use a simulator or test load. Keep electrodes off people.
// SMART_HEALTH_IOT_CODES: DFRobot SEN0213 ECG, ESP32-WROOM-32
// V2.0 - independent ADC task and buffered SPP/USB data transport.
// Bench testing only. Do NOT connect body electrodes with mains/USB power.
// This prototype is NOT a medical device.
#include <Arduino.h>
#include "BluetoothSerial.h"
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
#include <freertos/queue.h>
#include <esp_timer.h>
#include <ctype.h>
#include <stdio.h>
#include <string.h>
#include "aiota_wifi.h"  // AIOTA: optional Wi-Fi link (see aiota_wifi.h)

BluetoothSerial SerialBT;
AiotaWifi wifi;
constexpr char ID[] = "SH-ECG-001";
constexpr uint8_t PIN = 34;
constexpr float R1_OHMS = 2200.0f;   // OUT to GPIO34
constexpr float R2_OHMS = 10000.0f;  // GPIO34 to GND
constexpr float DIVIDER_GAIN = (R1_OHMS + R2_OHMS) / R2_OHMS;
constexpr uint32_t HZ = 250, PERIOD_US = 1000000UL / HZ;
constexpr uint16_t N = 100;  // nominal 400 ms packets
constexpr uint8_t QUEUE_DEPTH = 6;

enum Cmd : uint8_t { START, STOP, CMD_STATUS, READ, RESET };
struct Reply {
  Cmd command;
  bool ok;
  bool streaming;
  uint32_t total, missed, dropped;
  uint16_t adc;
  uint32_t mv;
};
struct Frame {
  uint16_t samples[N];
  uint64_t firstUs, lastUs, elapsedUs;
  uint32_t sequence, total, missed, dropped, mv;
};
QueueHandle_t commands, replies, dataQueue;
TaskHandle_t samplerHandle;
bool taskReady = false;
char json[2048];

struct InputLine {
  char buf[48];
  uint8_t length = 0;
  bool overflow = false;
};
InputLine usbInput, btInput;
bool wasConnected = false;

bool linked() { return SerialBT.hasClient(); }
void output(const char *s) {
  Serial.println(s);
  if (linked()) SerialBT.println(s);
  wifi.println(s);
}
const char *name(Cmd c) {
  switch(c) {
    case START: return "START"; case STOP: return "STOP";
    case CMD_STATUS: return "STATUS"; case READ: return "READ";
    default: return "RESET";
  }
}
void error(const char *reason) {
  snprintf(json, sizeof(json), "{\"schema_version\":\"1.0\",\"firmware_version\":\"2.0\","
    "\"type\":\"error\",\"device_id\":\"%s\",\"error\":\"%s\"}", ID, reason);
  output(json);
}

// Only this task owns ADC access and acquisition state.
// JSON formatting and USB/Bluetooth writes run in loop(), never in this task.
void acquisitionTask(void *) {
  bool running = false;
  uint32_t seq = 0, total = 0, missed = 0, dropped = 0;
  uint64_t nextUs = 0, runStartUs = 0;
  uint16_t count = 0;
  Frame f{};
  for (;;) {
    Cmd c;
    if (xQueueReceive(commands, &c, 0) == pdTRUE) {
      Reply r{};
      r.command = c; r.ok = true;
      switch(c) {
        case START:
          if (!running) {
            seq = total = missed = dropped = count = 0;
            xQueueReset(dataQueue);
            runStartUs = nextUs = esp_timer_get_time();
            running = true;
          }
          break;
        case STOP:
          running = false; count = 0;
          xQueueReset(dataQueue);
          break;
        case RESET:
          running = false;
          seq = total = missed = dropped = count = 0;
          xQueueReset(dataQueue);
          break;
        case READ:
          // Diagnostic conversion is performed only while idle.
          if (running) r.ok = false;
          else { r.adc = analogRead(PIN); r.mv = analogReadMilliVolts(PIN); }
          break;
        case CMD_STATUS: break;
      }
      r.streaming = running; r.total = total; r.missed = missed; r.dropped = dropped;
      // Never block sampling for a response. Queue sizes accommodate normal commands.
      xQueueSend(replies, &r, 0);
    }

    if (running) {
      uint64_t now = esp_timer_get_time();
      if (now >= nextUs) {
        uint64_t lost = (now - nextUs) / PERIOD_US;
        missed += (uint32_t)lost;
        nextUs += (lost + 1) * PERIOD_US;
        if (!count) f.firstUs = now;
        f.lastUs = now;
        f.samples[count++] = analogRead(PIN);
        ++total;
        if (count == N) {
          // Calibrated millivolts from an additional conversion.
          f.mv = analogReadMilliVolts(PIN);
          f.elapsedUs = now - runStartUs + PERIOD_US;
          f.sequence = ++seq;
          f.total = total; f.missed = missed; f.dropped = dropped;
          if (xQueueSend(dataQueue, &f, 0) != pdTRUE) ++dropped;
          count = 0;
        }
      }
    }
    vTaskDelay(1); // Arduino ESP32 normally uses 1 ms FreeRTOS ticks
  }
}

bool nearRail(uint16_t v) { return v <= 20 || v >= 4075; }

void sendReply(const Reply &r) {
  const char *mode = r.streaming ? "STREAMING" : "IDLE";
  if (r.command == CMD_STATUS) {
    snprintf(json, sizeof(json),
      "{\"schema_version\":\"1.0\",\"firmware_version\":\"2.0\",\"type\":\"status\","
      "\"device_id\":\"%s\",\"sensor\":\"DFROBOT_SEN0213\",\"mode\":\"%s\","
      "\"bluetooth_connected\":%s,\"gpio\":%u,\"adc_bits\":12,\"sampling_hz_nominal\":%lu,"
      "\"r1_ohms\":%.0f,\"r2_ohms\":%.0f,\"voltage_correction\":%.4f,"
      "\"samples_total\":%lu,\"missed_samples_total\":%lu,\"dropped_packets_total\":%lu,"
      "\"measurement_valid\":false,\"calibration\":\"UNVALIDATED\",\"clinical_use\":false}",
      ID, mode, linked()?"true":"false", (unsigned)PIN, (unsigned long)HZ,
      R1_OHMS, R2_OHMS, DIVIDER_GAIN,
      (unsigned long)r.total, (unsigned long)r.missed, (unsigned long)r.dropped);
  } else if (r.command == READ && r.ok) {
    const char *quality = nearRail(r.adc) ? "ADC_NEAR_RAIL" :
      r.mv * DIVIDER_GAIN >= 3200.0f ? "SENSOR_OUTPUT_HIGH_CHECK" : "RAW_ACQUISITION";
    snprintf(json, sizeof(json),
      "{\"schema_version\":\"1.0\",\"firmware_version\":\"2.0\",\"type\":\"diagnostic\","
      "\"device_id\":\"%s\",\"ecg_adc\":%u,\"adc_input_v\":%.4f,"
      "\"sensor_output_v_est\":%.4f,\"status\":\"%s\","
      "\"measurement_valid\":false,\"calibration\":\"UNVALIDATED\",\"clinical_use\":false}",
      ID, (unsigned)r.adc, r.mv / 1000.0, r.mv * DIVIDER_GAIN / 1000.0, quality);
  } else {
    snprintf(json, sizeof(json),
      "{\"schema_version\":\"1.0\",\"firmware_version\":\"2.0\",\"type\":\"ack\","
      "\"device_id\":\"%s\",\"command\":\"%s\",\"ok\":%s,\"state\":\"%s\"}",
      ID, name(r.command), r.ok?"true":"false", r.ok?mode:"STOP_FIRST");
  }
  output(json);
}

void sendFrame(const Frame &f) {
  uint16_t lo=4095, hi=0; uint32_t sum=0; unsigned rail=0;
  for (uint16_t i=0; i<N; ++i) {
    uint16_t a=f.samples[i];
    if(a<lo)lo=a;
    if(a>hi)hi=a;
    sum+=a; if(nearRail(a))++rail;
  }
  float mean=(float)sum/N;
  float intra=f.lastUs>f.firstUs?(N-1)*1000000.0/(f.lastUs-f.firstUs):0;
  float effective=f.elapsedUs?f.total*1000000.0/f.elapsedUs:0;
  const char *quality = rail>=N/5?"ADC_NEAR_RAIL":
    f.mv*DIVIDER_GAIN>=3200.0f?"SENSOR_OUTPUT_HIGH_CHECK":
    hi-lo<5?"FLAT_SIGNAL":"RAW_ACQUISITION";
  int pos=snprintf(json,sizeof(json),
    "{\"schema_version\":\"1.0\",\"firmware_version\":\"2.0\",\"type\":\"measurement\","
    "\"device_id\":\"%s\",\"sensor\":\"DFROBOT_SEN0213\",\"sequence\":%lu,"
    "\"uptime_ms\":%llu,\"bluetooth_connected\":%s,\"sampling_hz_nominal\":%lu,"
    "\"sampling_hz_observed\":%.2f,\"sampling_hz_effective\":%.2f,\"samples\":%u,"
    "\"samples_total\":%lu,\"missed_samples_total\":%lu,\"dropped_packets_total\":%lu,"
    "\"measurements\":{\"adc_min\":%u,\"adc_max\":%u,\"adc_mean\":%.2f,"
    "\"adc_p2p\":%u,\"rail_samples\":%u,\"adc_input_v_last_est\":%.4f,"
    "\"sensor_output_v_last_est\":%.4f,\"heart_rate_bpm\":null,\"ecg_adc\":[",
    ID,(unsigned long)f.sequence,(unsigned long long)(f.lastUs/1000),
    linked()?"true":"false",(unsigned long)HZ,intra,effective,(unsigned)N,
    (unsigned long)f.total,(unsigned long)f.missed,(unsigned long)f.dropped,
    (unsigned)lo,(unsigned)hi,mean,(unsigned)(hi-lo),rail,
    f.mv/1000.0,f.mv*DIVIDER_GAIN/1000.0);
  if(pos<0||(size_t)pos>=sizeof(json))return;
  for(uint16_t i=0;i<N;++i) {
    int n=snprintf(json+pos,sizeof(json)-pos,"%s%u",i?",":"",(unsigned)f.samples[i]);
    if(n<0||(size_t)n>=sizeof(json)-pos)return;
    pos+=n;
  }
  int n=snprintf(json+pos,sizeof(json)-pos,
    "]},\"status\":\"%s\",\"measurement_valid\":false,"
    "\"calibration\":\"UNVALIDATED\",\"clinical_use\":false}",quality);
  if(n>=0&&(size_t)n<sizeof(json)-pos)output(json);
}

void commandLine(char *s) {
  while(*s && isspace((unsigned char)*s))++s;
  size_t n=strlen(s);
  while(n&&isspace((unsigned char)s[n-1]))s[--n]='\0';
  for(size_t i=0;i<n;++i)s[i]=toupper((unsigned char)s[i]);
  if(!n)return;
  if(wifi.command(s))return;
  if(!strcmp(s,"HELP")){
    output("{\"schema_version\":\"1.0\",\"firmware_version\":\"2.0\",\"type\":\"help\","
      "\"device_id\":\"SH-ECG-001\",\"commands\":[\"START\",\"STOP\",\"STATUS\","
      "\"READ\",\"RESET\",\"HELP\"],\"read_requires_idle\":true}");
    return;
  }
  Cmd c;
  if(!strcmp(s,"START")||!strcmp(s,"S"))c=START;
  else if(!strcmp(s,"STOP")||!strcmp(s,"X"))c=STOP;
  else if(!strcmp(s,"STATUS"))c=CMD_STATUS;
  else if(!strcmp(s,"READ"))c=READ;
  else if(!strcmp(s,"RESET"))c=RESET;
  else {error("INVALID_COMMAND");return;}
  if(!taskReady){error("ACQUISITION_TASK_NOT_READY");return;}
  if(xQueueSend(commands,&c,0)!=pdTRUE)error("COMMAND_QUEUE_FULL");
}

// Commands arriving over Wi-Fi (already upper-cased, at most 47 characters).
void wifiCommand(const char *s){ char b[48]; strncpy(b,s,sizeof(b)-1); b[sizeof(b)-1]=0; commandLine(b); }

void poll(Stream &p,InputLine &b) {
  for(unsigned i=0;i<32&&p.available();++i){
    int c=p.read(); if(c<0)break;
    if(c=='\n'||c=='\r'){
      if(b.overflow)error("COMMAND_TOO_LONG");
      else if(b.length){b.buf[b.length]='\0';commandLine(b.buf);}
      b.length=0;b.overflow=false;
    }else if(!b.overflow){
      if(b.length<sizeof(b.buf)-1)b.buf[b.length++]=(char)c;
      else b.overflow=true;
    }
  }
}

void setup(){
  Serial.begin(115200);
  pinMode(PIN,INPUT);
  analogReadResolution(12);
  analogSetPinAttenuation(PIN,ADC_11db);
  SerialBT.begin(ID); // no bool conversion; compatible with BTStatus API
  wifi.begin(ID, output);
  commands=xQueueCreate(8,sizeof(Cmd));
  replies=xQueueCreate(16,sizeof(Reply));
  dataQueue=xQueueCreate(QUEUE_DEPTH,sizeof(Frame));
  if(commands && replies && dataQueue)
    taskReady=xTaskCreatePinnedToCore(acquisitionTask,"ECG_ADC",4096,nullptr,3,
        &samplerHandle,1)==pdPASS;
  if(!taskReady){error("ACQUISITION_TASK_INIT_FAILED");return;}
  output("{\"schema_version\":\"1.0\",\"firmware_version\":\"2.0\",\"type\":\"boot\","
    "\"device_id\":\"SH-ECG-001\",\"mode\":\"IDLE\",\"next_command\":\"HELP\"}");
}

void loop(){
  poll(Serial,usbInput);
  bool bt=linked();
  if(bt)poll(SerialBT,btInput);
  else if(wasConnected){btInput.length=0;btInput.overflow=false;}
  wasConnected=bt;
  wifi.loop(wifiCommand);
  if(taskReady){
    Reply r;
    if(xQueueReceive(replies,&r,0)==pdTRUE)sendReply(r);
    Frame f;
    if(xQueueReceive(dataQueue,&f,0)==pdTRUE)sendFrame(f);
  }
  delay(1);
}
