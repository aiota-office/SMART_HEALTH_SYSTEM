// DFRobot Gravity SEN0518 with onboard MCU, switch in I2C mode.
#include <Arduino.h>
#include <Wire.h>
#include <BluetoothSerial.h>
#include "aiota_wifi.h"  // AIOTA: optional Wi-Fi link (see aiota_wifi.h)
// Register map checked against DFRobot_BloodOxygen_S 1.1.0.
BluetoothSerial radio;
AiotaWifi wifi;
constexpr uint8_t address=0x57;
bool control(uint8_t operation){
  Wire.beginTransmission(address);
  Wire.write(uint8_t(0x20));Wire.write(uint8_t(0));Wire.write(operation);
  return Wire.endTransmission()==0;
}
bool readPair(int &h,int &s){
  Wire.beginTransmission(address);
  Wire.write(uint8_t(0x0c));
  if(Wire.endTransmission()!=0 || Wire.requestFrom(address,size_t(8))!=8)return false;
  uint8_t packet[8];
  for(auto &b:packet){
    int c=Wire.read();
    if(c<0)return false;
    b=uint8_t(c);
  }
  s=packet[0];
  h=(packet[2]||packet[3]||packet[4])?-1:packet[5];
  return true;
}
bool running=false, collecting=false;
uint32_t nextRead=0, seq=0;
void emitLine(const String &s){
  Serial.println(s);
  if(radio.hasClient()) radio.println(s);
  wifi.println(s.c_str());
}
void emitText(const char *s){ emitLine(String(s)); }
void applyCommand(const String &line){
  if(wifi.command(line.c_str()))return;
  if(line=="START"){running=true;}
  if(line=="STOP"){
    running=false;
    if(collecting) control(2);
    collecting=false;nextRead=millis();
  }
  if(line.length())emitLine(running?"{\"type\":\"status\",\"running\":true}":"{\"type\":\"status\",\"running\":false}");
}
void wifiCommand(const char *s){ applyCommand(String(s)); }
void listen(Stream &port,String &line){
  while(port.available()){
    char c=port.read();
    if(c=='\n'||c=='\r'){
      line.trim();line.toUpperCase();
      applyCommand(line);
      line="";
    }else if(line.length()<40)line+=c;
  }
}
void setup(){
  Serial.begin(115200);
  Wire.begin(21,22);
  radio.begin("SH-OXI-001");
  wifi.begin("SH-OXI-001", emitText);
}
void loop(){
  static String a,b;
  listen(Serial,a);listen(radio,b);
  wifi.loop(wifiCommand);
  delay(3);
  if(!running || int32_t(millis()-nextRead)<0)return;
  nextRead=millis()+4000;
  if(!collecting){
    collecting=control(1);
    if(collecting)return;
  }
  int h=-1,s=-1;
  if(collecting&&!readPair(h,s))collecting=false;
  String hr=h>0 && h<255?String(h):String("null");
  String sp=s>0 && s<=100?String(s):String("null");
  const char *state=!collecting?"SENSOR_ERROR":(hr=="null"||sp=="null")?"MEASUREMENT_NOT_ESTABLISHED":"REPORTED";
  char buf[380];
  snprintf(buf,sizeof(buf),R"({"type":"measurement","device_id":"SH-OXI-001","sensor":"SEN0518","sequence":%lu,"heart_rate_bpm":%s,"spo2_pct":%s,"status":"%s","calibration":"UNVALIDATED","clinical_use":false})",
    (unsigned long)++seq,hr.c_str(),sp.c_str(),state);
  emitLine(buf);
}
