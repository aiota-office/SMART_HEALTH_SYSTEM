// Bench only. Use a simulator or test load. Keep electrodes off people.
// SH-RESP-001 | Seeed XIAO ESP32-C6 + MR60BHA2
// Enable USB CDC On Boot. USB lines or one ASCII command per BLE write.
// START / STOP control reporting only. STATUS gives one snapshot.
// Bench testing only. BLE is unencrypted. Do not transmit patient data.
#include <Arduino.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLE2902.h>
#include <atomic>
/*
MIT License

Copyright (c) 2024 Seeed Studio

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/

// SeeedmmWave.h
#ifndef SEEEDMMWAVE_H
#define SEEEDMMWAVE_H

#include <Arduino.h>
#include <stdint.h>

#ifdef ESP_ARDUINO_VERSION_MAJOR
#  if ESP_ARDUINO_VERSION >= ESP_ARDUINO_VERSION_VAL(3, 0, 0)
// Code for version 3.x
#  else
// Code for version 2.x
#  endif
#else
// Code for version 1.x
#endif

#ifndef ESP32
#  error "Currently this library only supports ESP32"
#endif

#include <memory>
#include <queue>

#ifndef _MMWAVE_DEBUG
  #define _MMWAVE_DEBUG 0
#endif

#ifndef _UART_BAUD
#  define _UART_BAUD 115200
#else
#  warning "Notice: the uart baud of mmWave serial should be 115200"
#endif

#define MAX_QUEUE_SIZE    10
#define FRAME_BUFFER_SIZE 512
#define SOF_BYTE          0x01

// Frame structure sizes
#define SIZE_SOF        1
#define SIZE_ID         2
#define SIZE_LEN        2
#define SIZE_TYPE       2
#define SIZE_HEAD_CKSUM 1
#define SIZE_FRAME_HEADER                                                      \
  (SIZE_SOF + SIZE_ID + SIZE_LEN + SIZE_TYPE + SIZE_HEAD_CKSUM)
#define SIZE_DATA_CKSUM 1

#if defined(__BYTE_ORDER__) && __BYTE_ORDER__ == __ORDER_BIG_ENDIAN__
#  define SEEED_WAVE_IS_BIG_ENDIAN 1
#elif defined(__BYTE_ORDER__) && __BYTE_ORDER__ == __ORDER_LITTLE_ENDIAN__
#  define SEEED_WAVE_IS_BIG_ENDIAN 0
#else
#  warning "Unable to determine the size end system"
#endif

#ifndef ESP32

#endif

#define MMWaveMaxQueueSize 120

class SeeedmmWave {
 private:
  HardwareSerial* _serial;
  uint32_t _baud;
  uint32_t _wait_delay;

  std::queue<std::vector<uint8_t>> byteQueue;

 protected:
  size_t expectedFrameLength(const std::vector<uint8_t>& buffer);
  uint8_t calculateChecksum(const uint8_t* data, size_t len);
  bool validateChecksum(const uint8_t* data, size_t len,
                        uint8_t expected_checksum);
  float extractFloat(const uint8_t* bytes) const;
  uint32_t extractU32(const uint8_t* bytes) const;
  void floatToBytes(float value, uint8_t* bytes);
  void uint32ToBytes(uint32_t value, uint8_t* bytes);

  bool processFrame(const uint8_t* frame_bytes, size_t len,
                    uint16_t data_type = 0xFFFF);
  /**
   * @brief Handle different types of data frames.
   *
   * This is a pure virtual function that must be overridden by derived classes
   * to handle specific types of data frames. The function processes the data
   * based on the type and data length, and performs necessary actions.
   *
   * @param _type The type of the data frame.
   * @param data The pointer to the data buffer.
   * @param data_len The length of the data buffer.
   * @return true if the data is processed successfully, false otherwise.
   */
  virtual bool handleType(uint16_t _type, const uint8_t* data,
                          size_t data_len) = 0;

  std::vector<uint8_t> packetFrame(uint16_t type, const uint8_t* data = nullptr,
                                   size_t len = 0);
  bool sendFrame(const std::vector<uint8_t>& frame);

 public:
  SeeedmmWave() {}
  virtual ~SeeedmmWave() {
    if (_serial) {
      _serial->end();
      _serial = nullptr;
    }
  }

  void begin(HardwareSerial* serial, uint32_t baud = _UART_BAUD,
             uint32_t wait_delay = 1, int rst = -1);
  int available();
  int read(void);
  int read(char* data, int length);
  size_t write(const uint8_t* buffer, size_t size);
  size_t write(const char* buffer, size_t size);

  /**
   * @brief Send a frame of data.
   *
   * @attention This function constructs and sends a frame of data, including
   * the frame header, data, and checksums.
   *
   * @param type The type of the frame.
   * @param data The data to include in the frame. Defaults to nullptr.
   * @param len The length of the data. Defaults to 0.
   * @retval True if the frame is sent successfully
   * @retval False otherwise.
   */
  bool update(uint32_t timeout = 100);
  void fetch(uint32_t timeout = 1000);
  bool fetchType(uint16_t data_type = 0xFFFF, uint32_t timeout = 1000);
  bool send(uint16_t type, const uint8_t* data = nullptr, size_t data_len = 0);

  bool processQueuedFrames(uint16_t data_type = 0xFFFF,
                           uint32_t timeout   = 1000);

};

void printHexBuff(const std::vector<uint8_t>& buffer);

#endif  // SEEEDMMWAVE_H

// SEEED_MR60BHA2.h
/**
 * @file SEEED_MR60BHA2.h
 * @date  02 July 2024
 * @author Spencer Yan
 *
 * @note Description of the file
 *
 * @copyright © 2024, Seeed Studio
 *
 * @attention MR60BHA2 module is used to monitor breath and heart rate
 */

#ifndef SEEED_MR60BHA2_H
#define SEEED_MR60BHA2_H


#define MAX_TARGET_NUM    3

#define RANGE_STEP 17.28f

enum class TypeHeartBreath : uint16_t {
  TypeHeartBreathPhase    = 0x0A13,
  TypeBreathRate          = 0x0A14,
  TypeHeartRate           = 0x0A15,
  TypeHeartBreathDistance = 0x0A16,
  Report3DPointCloudDetection   = 0x0A08,
  Report3DPointCloudTargetInfo = 0x0A04,
  ReportHumanDetection       = 0x0F09,
  ReportFirmware          = 0xFFFF,
};

typedef struct HeartBreath {
  float total_phase;
  float breath_phase;
  float heart_phase;
} HeartBreath;

typedef struct TargetN {
  float x_point;
  float y_point;
  int32_t dop_index;
  int32_t cluster_index;
} TargetN;

typedef struct FirmwareVersion {
  uint8_t project_name;
  uint8_t major_version;
  uint8_t sub_version;
  uint8_t modified_version;
} FirmwareVersion;

typedef union FirmwareInfo {
  FirmwareVersion firmware_verson;
  uint32_t value;
};

typedef struct PeopleCounting {
  std::vector<TargetN> targets;
} PeopleCounting;

class SEEED_MR60BHA2 : public SeeedmmWave {
 private:
  /* HeartBreath */
  HeartBreath _heart_breath = {0};

  /* BreathRate */
  float _breath_rate;

  /* HeartRate */
  float _heart_rate;

  /* HeartBreathDistance */
  uint32_t _rangeFlag;
  float _range;

  /* HumanDetection */
  bool _isHumanDetected;             // 0 : no one            1 : There is someone
  bool _isHumanDetectionValid;

  /* PeopleCounting PointCloud */
  PeopleCounting _people_counting_point_cloud;
  bool _isPeopleCountingPointCloudValid;
 
  /* PeopleCounting TargetInfo */
  PeopleCounting _people_counting_target_info;
  bool _isPeopleCountingTargetInfoValid;


  FirmwareInfo _firmware_info;
  bool _isFirmwareInfoValid     = false;

  bool _isHeartBreathPhaseValid = false;
  bool _isBreathRateValid       = false;
  bool _isHeartRateValid        = false;
  bool _isDistanceValid         = false;

 public:
  SEEED_MR60BHA2() {}

  virtual ~SEEED_MR60BHA2() {}

  bool handleType(uint16_t _type, const uint8_t* data,
                  size_t data_len) override;

  bool getHeartBreathPhases(float& total_phase, float& breath_phase,
                            float& heart_phase);
  bool getBreathRate(float& rate);
  bool getHeartRate(float& rate);
  bool getDistance(float& distance);
  bool getPeopleCountingPointCloud(PeopleCounting& point_cloud);
  bool getPeopleCountingTargetInfo(PeopleCounting& target_info);
  bool isHumanDetected();
  bool getFirmwareInfo(FirmwareInfo& firmware_info);
};

#endif /*SEEED_MR60BHA2_H*/

// SeeedmmWave.cpp

/**
 * @brief Print the buffer content in hexadecimal format.
 *
 * @param buffer The input buffer to be printed.
 *
 * @note This function prints the content of the input buffer in hexadecimal
 * format. If the buffer contains more than 5 bytes, it highlights the 6th and
 * 7th bytes by enclosing them in brackets.
 */
void printHexBuff(const std::vector<uint8_t>& buffer) {
  if (buffer.size() < 5) {
    // Buffer size is too small to process
    Serial.println("Buffer too small");
    return;
  }

  uint16_t data_size = buffer[3] << 8 | buffer[4];

  for (size_t i = 0; i < buffer.size(); ++i) {
    if (i == 5 && i + 1 < buffer.size()) {
      Serial.print("[");
      Serial.print(buffer[i] < 16 ? "0" : "");
      Serial.print(buffer[i], HEX);
      Serial.print(" ");
      Serial.print(buffer[i + 1] < 16 ? "0" : "");
      Serial.print(buffer[i + 1], HEX);
      Serial.print("] ");
      ++i;  // Skip the next byte as it's already printed
    } else if (i > 7 && data_size > 0 && i + data_size <= buffer.size()) {
      Serial.print("[");
      size_t j = i;
      for (; j < i + data_size - 1; ++j) {
        Serial.print(buffer[j] < 16 ? "0" : "");
        Serial.print(buffer[j], HEX);
        Serial.print(" ");
      }
      Serial.print(buffer[j] < 16 ? "0" : "");
      Serial.print(buffer[j], HEX);
      Serial.print("] ");
      i += data_size - 1;  // Skip the printed bytes
      data_size = 0;
    } else {
      Serial.print(buffer[i] < 16 ? "0" : "");
      Serial.print(buffer[i], HEX);
      Serial.print(" ");
    }
  }
  Serial.println();
}

/**
 * @brief Calculate the expected frame length from the buffer.
 *
 * @param buffer The input buffer containing frame data.
 * @return The expected frame length.
 *
 * @note This function calculates the expected frame length based on the
 * buffer's content. It checks the buffer size to ensure it contains at least
 * the frame header, then calculates the total frame length by adding the data
 * length and checksum size to the frame header size.
 */
size_t SeeedmmWave::expectedFrameLength(const std::vector<uint8_t>& buffer) {
  if (buffer.size() < SIZE_FRAME_HEADER) {
    return SIZE_FRAME_HEADER;  // minimum frame header size
  }
  size_t len = (buffer[3] << 8) | buffer[4];
  return SIZE_FRAME_HEADER + len + SIZE_DATA_CKSUM;
}

/**
 * @brief Calculate the checksum for a byte array.
 *
 * This function calculates the checksum for the provided byte array using an
 * XOR-based checksum algorithm.
 *
 * @param data The byte array to calculate the checksum for.
 * @param len The length of the byte array.
 * @return The calculated checksum.
 */
uint8_t SeeedmmWave::calculateChecksum(const uint8_t* data, size_t len) {
  uint8_t checksum = 0;
  for (size_t i = 0; i < len; i++) {
    checksum ^= data[i];
  }
  checksum = ~checksum;
  return checksum;
}

/**
 * @brief Validate the checksum of a byte array.
 *
 * This function validates the checksum of the provided byte array by comparing
 * it to the expected checksum.
 *
 * @param data The byte array to validate.
 * @param len The length of the byte array.
 * @param expected_checksum The expected checksum.
 * @return True if the checksum is valid, false otherwise.
 */
bool SeeedmmWave::validateChecksum(const uint8_t* data, size_t len,
                                   uint8_t expected_checksum) {
  return calculateChecksum(data, len) == expected_checksum;
}

/**
 * @brief Convert a float value to a byte array.
 *
 * This function converts a float value to a byte array.
 *
 * @param value The float value to convert.
 * @param bytes The byte array to store the converted value.
 */
void SeeedmmWave::floatToBytes(float value, uint8_t* bytes) {
  union {
    float f;
    uint8_t bytes[sizeof(float)];
  } floatUnion;

  floatUnion.f = value;
#if SEEED_WAVE_IS_BIG_ENDIAN == 1
  for (size_t i = 0; i < sizeof(float); ++i) {
    bytes[i] = floatUnion.bytes[sizeof(float) - 1 - i];
  }
#else
  for (size_t i = 0; i < sizeof(float); ++i) {
    bytes[i] = floatUnion.bytes[i];
  }
#endif
}

/**
 * @brief Convert a 32-bit unsigned integer to a byte array.
 *
 * This function converts a 32-bit unsigned integer to a byte array.
 *
 * @param value The 32-bit unsigned integer to convert.
 * @param bytes The byte array to store the converted value.
 */
void SeeedmmWave::uint32ToBytes(uint32_t value, uint8_t* bytes) {
  uint8_t* p = reinterpret_cast<uint8_t*>(&value);
  for (size_t i = 0; i < sizeof(uint32_t); ++i) {
    bytes[i] = p[i];
  }
}

/**
 * @brief Extract a float value from a byte array.
 *
 * @param bytes The byte array containing the float value.
 * @return The extracted float value.
 */
float SeeedmmWave::extractFloat(const uint8_t* bytes) const {
  return *reinterpret_cast<const float*>(bytes);
}

/**
 * @brief Extract a 32-bit unsigned integer from a byte array.
 *
 * This function extracts a 32-bit unsigned integer from the provided byte
 * array.
 *
 * @param bytes The byte array containing the 32-bit unsigned integer.
 * @return The extracted 32-bit unsigned integer.
 */
uint32_t SeeedmmWave::extractU32(const uint8_t* bytes) const {
  return *reinterpret_cast<const uint32_t*>(bytes);
}

/**
 * @brief Initialize the SeeedmmWave object.
 *
 *
 * @param serial Pointer to the hardware serial object.
 * @param baud The baud rate for the serial communication.
 * @param wait_delay The delay time to wait for the sensor.
 * @param rst The reset pin number. If negative, no reset is performed.
 *
 * @note This function initializes the SeeedmmWave object by setting the serial
 * port, baud rate, wait delay, and optionally resetting the hardware.
 */
void SeeedmmWave::begin(HardwareSerial* serial, uint32_t baud,
                        uint32_t wait_delay, int rst) {
  this->_serial     = serial;
  this->_baud       = baud;
  this->_wait_delay = wait_delay;

  _serial->setRxBufferSize(1024 * 32);
  _serial->begin(_baud);
  _serial->setTimeout(1000);

  // _serial->setRxFIFOFull(20);
  if (rst >= 0) {
    pinMode(rst, OUTPUT);
    digitalWrite(rst, LOW);
    delay(50);
    digitalWrite(rst, HIGH);
    delay(500);
  }
}

/**
 * @brief Check the availability of data on the serial port.
 *
 * This function returns the number of bytes available for reading from the
 * serial port.
 *
 * @return The number of bytes available.
 */
int SeeedmmWave::available() {
  return _serial ? _serial->available() : 0;
}

/**
 * @brief Read data from the serial port.
 *
 * @param data The buffer to store the read data.
 * @param length The number of bytes to read.
 * @return The number of bytes actually read.
 */
int SeeedmmWave::read(char* data, int length) {
  return _serial ? _serial->readBytes(data, length) : 0;
}

int SeeedmmWave::read(void) {
  return _serial ? _serial->read() : 0;
}

size_t SeeedmmWave::write(const uint8_t* buffer, size_t size) {
  return _serial ? _serial->write(buffer, size) : 0;
}

size_t SeeedmmWave::write(const char* buffer, size_t size) {
  return _serial ? _serial->write(buffer, size) : 0;
}

/**
 * @brief Process a received frame of data.
 *
 * @attention This function processes a received frame of data, validating the
 * checksums and handling the frame based on its type.
 *
 * @param frame_bytes The byte array containing the frame data.
 * @param len The length of the frame data.
 * @param data_type The expected data type of the frame. Defaults to 0xFFFF.
 * @return True if the frame is successfully processed, false otherwise.
 */
bool SeeedmmWave::processFrame(const uint8_t* frame_bytes, size_t len,
                               uint16_t data_type) {
  if (len < SIZE_FRAME_HEADER)
    return false;  // Not enough data to process header

  uint16_t id        = (frame_bytes[1] << 8) | frame_bytes[2];
  uint16_t data_len  = (frame_bytes[3] << 8) | frame_bytes[4];
  uint16_t type      = (frame_bytes[5] << 8) | frame_bytes[6];
  uint8_t head_cksum = frame_bytes[7];
  uint8_t data_cksum = frame_bytes[SIZE_FRAME_HEADER + data_len];

  // Only proceed if the type matches or if data_type is set to the default,
  // indicating no specific type is required
  if (data_type != 0xFFFF && data_type != type)
    return false;
  // Checksum validation6
  if (!validateChecksum(frame_bytes, SIZE_FRAME_HEADER - SIZE_DATA_CKSUM,
                        head_cksum) ||
      !validateChecksum(&frame_bytes[SIZE_FRAME_HEADER], data_len,
                        data_cksum)) {
    return false;
  }

  return handleType(type, &frame_bytes[SIZE_FRAME_HEADER], data_len);
}

std::vector<uint8_t> SeeedmmWave::packetFrame(uint16_t type,
                                              const uint8_t* data, size_t len) {
  static uint16_t _id = 0x8000;
  std::vector<uint8_t>
      frame;  // SOF, ID, LEN, TYPE, HEAD_CKSUM, DATA, DATA_CKSUM

  frame.push_back(SOF_BYTE);     // Start of Frame
  frame.push_back(_id >> 8);     // ID high byte
  frame.push_back(_id & 0xFF);   // ID low byte
  frame.push_back(len >> 8);     // Length high byte
  frame.push_back(len & 0xFF);   // Length low byte
  frame.push_back(type >> 8);    // Type high byte
  frame.push_back(type & 0xFF);  // Type low byte

  uint8_t head_cksum = calculateChecksum(frame.data(), frame.size());
  frame.push_back(head_cksum);  // Header checksum

  if (data != nullptr) {
    frame.insert(frame.end(), data, data + len);  // Insert data

    uint8_t data_cksum = calculateChecksum(data, len);
    frame.push_back(data_cksum);  // Data checksum
  }

  _id++;
  return frame;
}

bool SeeedmmWave::sendFrame(const std::vector<uint8_t>& frame) {
#if _MMWAVE_DEBUG == 1
  Serial.print("Send<<<");
  printHexBuff(frame);
#endif

  size_t totalBytesSent = 0;
  size_t frameSize      = frame.size();
  const uint8_t* data   = frame.data();

  while (totalBytesSent < frameSize) {
    size_t bytesToSend = frameSize - totalBytesSent;
    size_t bytesSent   = _serial->write(data + totalBytesSent, bytesToSend);

    // Ensure all bytes are actually written
    if (bytesSent > 0) {
      totalBytesSent += bytesSent;
    } else {
      // Handle the case where no bytes are sent
      Serial.println("Error: No bytes sent, retrying...");
    }

    // Wait for the data to be sent
    _serial->flush();
  }

  return totalBytesSent == frameSize;
}

/**
 * @brief Send a frame of data.
 *
 * @attention This function constructs and sends a frame of data, including
 * the frame header, data, and checksums.
 *
 * @param type The type of the frame.
 * @param data The data to include in the frame. Defaults to nullptr.
 * @param len The length of the data. Defaults to 0.
 * @return True if the frame is sent successfully, false otherwise.
 */
bool SeeedmmWave::send(uint16_t type, const uint8_t* data, size_t data_len) {
  std::vector<uint8_t> frame = packetFrame(type, data, data_len);
  return sendFrame(frame);
}

void SeeedmmWave::fetch(uint32_t timeout) {
  static bool startFrame = false;
  static std::vector<uint8_t> frameBuffer;
  uint32_t expire_time = millis() + timeout;
  uint16_t frameDataSize;
  do {
    size_t c_available = _serial->available();
    while (c_available--) {
      uint8_t byte = _serial->read();
      if (startFrame)  // Frame processing
      {
        frameBuffer.push_back(byte);
        // Serial.print("Read byte: ");
        // Serial.println(byte, HEX);
        if (frameBuffer.size() >= SIZE_FRAME_HEADER)  // right package
        {
          frameDataSize = (frameBuffer[3] << 8 | frameBuffer[4]);
          if (frameDataSize > FRAME_BUFFER_SIZE) {
            startFrame = false;
            continue;
          }
          if (frameBuffer.size() ==
              (SIZE_FRAME_HEADER + frameDataSize + SIZE_DATA_CKSUM)) {
            if (byteQueue.size() >= MMWaveMaxQueueSize) {
              byteQueue.pop();  // Discard the oldest frame
              // Serial.println("Queue full, discarding oldest frame");
            }
#if _MMWAVE_DEBUG == 1
            printHexBuff(frameBuffer);
#endif
            byteQueue.push(frameBuffer);  // Add the complete frame to the queue
            startFrame = false;
          }
        }
      } else {
        if (byte == SOF_BYTE) {  // Start of frame
          startFrame = true;
          frameBuffer.clear();
          frameBuffer.push_back(byte);  // insert 0x01
          // Serial.println("Start of Frame detected 0x01");
        }
      }
    }
  } while (millis() < expire_time);
}

bool SeeedmmWave::processQueuedFrames(uint16_t data_type, uint32_t timeout) {
  bool result = false;

  if (byteQueue.empty()) {
    return false;
  }

  uint32_t expire_time = millis() + timeout;
  do {
    std::vector<uint8_t> frame = byteQueue.front();
    byteQueue.pop();
#if _MMWAVE_DEBUG == 1
    printHexBuff(frame);  // Print received bytes
#endif
    if (!this->processFrame(frame.data(), frame.size(), data_type)) {
      continue;
    } else {
      result = true;
    }
  } while (!byteQueue.empty() && timeout);

  return result;
}

/**
 * @brief
 *
 * @param timeout better bigger than 10
 * @return true
 * @return false
 */
bool SeeedmmWave::update(uint32_t timeout) {
  this->fetch(timeout);
  return processQueuedFrames(0xFFFF, timeout);
}

bool SeeedmmWave::fetchType(uint16_t data_type, uint32_t timeout) {
  this->fetch(timeout);
  return processQueuedFrames(data_type);
}

// SEEED_MR60BHA2.cpp

/**
 * @brief Handle different types of heart and breath data.
 *
 * This function processes different types of heart and breath data based on
 * the type identifier. It first deletes any existing objects to avoid memory
 * leaks.
 *
 * @param _type The type identifier of the data.
 * @param data The pointer to the data buffer.
 * @param data_len The length of the data buffer.
 * @return true if the data is handled successfully.
 * @return false if there is an error in handling the data.
 */
bool SEEED_MR60BHA2::handleType(uint16_t _type, const uint8_t* data,
                                size_t data_len) {
  TypeHeartBreath type = static_cast<TypeHeartBreath>(_type);
  switch (type) {
    case TypeHeartBreath::TypeHeartBreathPhase: {
      _heart_breath.total_phase  = extractFloat(data);
      _heart_breath.breath_phase = extractFloat(data + sizeof(float));
      _heart_breath.heart_phase  = extractFloat(data + 2 * sizeof(float));
      _isHeartBreathPhaseValid   = true;
      break;
    }
    case TypeHeartBreath::TypeBreathRate: {
      _breath_rate       = extractFloat(data);
      _isBreathRateValid = true;
      break;
    }
    case TypeHeartBreath::TypeHeartRate: {
      _heart_rate       = extractFloat(data);
      _isHeartRateValid = true;
      break;
    }
    case TypeHeartBreath::TypeHeartBreathDistance: {
      _rangeFlag       = extractU32(data);
      _range           = extractFloat(data + sizeof(uint32_t));
      _isDistanceValid = true;
      break;
    }
    case TypeHeartBreath::ReportHumanDetection: {
      _isHumanDetected = data[0];
      _isHumanDetectionValid = true;
      break;
    }
    case TypeHeartBreath::Report3DPointCloudDetection: {
      size_t target_num = extractU32(data);  // Extract target quantity
      data += sizeof(uint32_t);

      std::vector<TargetN> received_targets; // Used to store parsed target data
      received_targets.reserve(target_num);

      for(size_t i = 0; i < target_num; i++)
      {
        TargetN target;
        target.x_point = extractFloat(data);
        data += sizeof(float);

        target.y_point = extractFloat(data);
        data += sizeof(float);

        target.dop_index = extractU32(data);
        data += sizeof(int32_t);

        target.cluster_index = extractU32(data);
        data += sizeof(int32_t);

        received_targets.push_back(target); // Add the resolved target to the container
      }

      // Store the received target data in the PeopleCounting object
      _people_counting_point_cloud.targets = std::move(received_targets);
      _isPeopleCountingPointCloudValid = true;

      break;
    }
    case TypeHeartBreath::Report3DPointCloudTargetInfo: {
      size_t target_num = extractU32(data);  // Extract target quantity
      data += sizeof(uint32_t);

      std::vector<TargetN> received_targets; // Used to store parsed target data
      received_targets.reserve(target_num);

      for(size_t i = 0; i < target_num; i++)
      {
        TargetN target;
        target.x_point = extractFloat(data);
        data += sizeof(float);

        target.y_point = extractFloat(data);
        data += sizeof(float);

        target.dop_index = extractU32(data);
        data += sizeof(int32_t);

        target.cluster_index = extractU32(data);
        data += sizeof(int32_t);

        received_targets.push_back(target); // Add the resolved target to the container
      }

      // Store the received target data in the PeopleCounting object
      _people_counting_target_info.targets = std::move(received_targets);
      _isPeopleCountingTargetInfoValid = true;

      break;
    }
    case TypeHeartBreath::ReportFirmware: {
      _firmware_info.value = extractU32(data);
      _isFirmwareInfoValid = true;
      break;
    }
    default:
      return false;  // Unhandled type
  }
  return true;
}

bool SEEED_MR60BHA2::getHeartBreathPhases(float& total_phase,
                                          float& breath_phase,
                                          float& heart_phase) {
  if (!_isHeartBreathPhaseValid)
    return false;
  _isHeartBreathPhaseValid = false;

  total_phase  = _heart_breath.total_phase;
  breath_phase = _heart_breath.breath_phase;
  heart_phase  = _heart_breath.heart_phase;
  return true;
}

bool SEEED_MR60BHA2::getBreathRate(float& rate) {
  if (!_isBreathRateValid)
    return false;
  _isBreathRateValid = false;
  rate               = _breath_rate;
  return true;
}

bool SEEED_MR60BHA2::getHeartRate(float& rate) {
  if (!_isHeartRateValid)
    return false;
  _isHeartRateValid = false;
  rate              = _heart_rate;
  return true;
}

bool SEEED_MR60BHA2::getDistance(float& distance) {
  if (!_isDistanceValid || !_rangeFlag)
    return false;
  _isDistanceValid = false;
  distance         = _range;
  return true;
}

bool SEEED_MR60BHA2::getPeopleCountingPointCloud(PeopleCounting& point_cloud) {
  if (!_isPeopleCountingPointCloudValid)
    return false;
  _isPeopleCountingPointCloudValid = false;
  point_cloud = std::move(_people_counting_point_cloud);
  return true;
}

bool SEEED_MR60BHA2::getPeopleCountingTargetInfo(PeopleCounting& target_info) {
  if (!_isPeopleCountingTargetInfoValid)
    return false;
  _isPeopleCountingTargetInfoValid = false;
  target_info = std::move(_people_counting_target_info);
  return true;
}

bool SEEED_MR60BHA2::isHumanDetected() {
  if (!_isHumanDetectionValid)
    return false;
  _isHumanDetectionValid = false;
  return _isHumanDetected;
}

bool SEEED_MR60BHA2::getFirmwareInfo(FirmwareInfo& firmware_info) {
  if (!_isFirmwareInfoValid)
    return false;
  _isFirmwareInfoValid = false;
  firmware_info = std::move(_firmware_info);
  return true;  
}


#if !ARDUINO_USB_CDC_ON_BOOT
#error Enable USB CDC On Boot in Tools before uploading.
#endif

#define DEVICE_NAME "SH-RESP-001"
#include "aiota_wifi.h"  // AIOTA: optional Wi-Fi link (see aiota_wifi.h)
AiotaWifi wifi;
#define SERVICE_ID "6e400001-b5a3-f393-e0a9-e50e24dcca9e"
#define WRITE_ID   "6e400002-b5a3-f393-e0a9-e50e24dcca9e"
#define NOTIFY_ID  "6e400003-b5a3-f393-e0a9-e50e24dcca9e"
SEEED_MR60BHA2 radar;
BLECharacteristic *outputChar;
BLE2902 *subscription;
std::atomic<bool> connected{false}, restartAdv{false};
QueueHandle_t commands;
bool streaming = true;
uint32_t lastReport=0, sequenceNo=0, lastFrame=0;
bool radarActive=false;

struct Reading {
  float value=0;
  uint32_t when=0;
  void add(float v) { value=isfinite(v) && v>0 ? v : 0; when=millis(); }
  String json(uint32_t now) {
    if (now-when>3500) value=0;
    return value>0 ? String(value,2) : String("null");
  }
};
Reading hr, rr, rangeReading;

class LinkEvents : public BLEServerCallbacks {
  void onConnect(BLEServer*) override { connected=true; }
  void onDisconnect(BLEServer*) override { connected=false; restartAdv=true; }
};
class InputEvents : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *c) override {
    String s=c->getValue();
    if (!s.length() || s.length()>20) return;
    char line[21]={};
    s.toCharArray(line,sizeof(line));
    xQueueSend(commands,line,0);
  }
};

void sendLine(String line) {
  wifi.println(line.c_str());
  line+='\n';
  if (Serial) Serial.print(line);
  // Fit the default ATT MTU. Reassemble up to newline on the receiver.
  for(size_t i=0; i<line.length() && connected && subscription->getNotifications(); i+=20) {
    size_t n=line.length()-i;
    outputChar->setValue((uint8_t*)line.c_str()+i,n>20?20:n);
    outputChar->notify();
    delay(12);
  }
}

void report() {
  uint32_t now=millis();
  String h=hr.json(now), r=rr.json(now), d=rangeReading.json(now);
  if(now-lastFrame>3500) radarActive=false;
  const char *state=!radarActive ? "NO_RADAR_FRAMES" :
    (h=="null" && r=="null") ? "WAITING_FOR_RATES" :
    (h=="null" || r=="null") ? "PARTIAL" : "RATES_RECEIVED";
  char buf[460];
  snprintf(buf,sizeof(buf),
    "{\"type\":\"measurement\",\"device_id\":\"" DEVICE_NAME "\",\"sensor\":\"MR60BHA2\","
    "\"sequence\":%lu,\"uptime_ms\":%lu,\"heart_rate_bpm\":%s,\"breaths_per_min\":%s,"
    "\"distance_m\":%s,\"status\":\"%s\",\"bluetooth_connected\":%s,\"streaming\":%s,"
    "\"calibration\":\"UNVALIDATED\",\"clinical_use\":false}",
    (unsigned long)++sequenceNo,(unsigned long)now,h.c_str(),r.c_str(),d.c_str(),state,
    connected?"true":"false",streaming?"true":"false");
  sendLine(buf);
}

void command(String s) {
  s.trim(); s.toUpperCase();
  if(!s.length()) return;
  if(wifi.command(s.c_str())) return;
  if(s=="STATUS") { report(); return; }
  if(s=="START" || s=="STOP") {
    streaming=(s=="START");
    sendLine(String("{\"type\":\"ack\",\"command\":\"")+s+"\"}");
  } else sendLine("{\"commands\":[\"START\",\"STOP\",\"STATUS\",\"HELP\"]}");
}

// JSON lines from the Wi-Fi helper, and commands arriving over Wi-Fi.
void sendText(const char *s) { sendLine(String(s)); }
void wifiCommand(const char *s) { command(String(s)); }

void setup() {
  Serial.begin(115200);
  Serial0.setRxBufferSize(4096);
  radar.begin(&Serial0);
  commands=xQueueCreate(8,21);
  if(!commands) { Serial.println("Command queue allocation failed"); while(true) delay(1000); }
  BLEDevice::init(DEVICE_NAME);
  BLEServer *server=BLEDevice::createServer();
  server->setCallbacks(new LinkEvents());
  BLEService *service=server->createService(SERVICE_ID);
  outputChar=service->createCharacteristic(NOTIFY_ID,BLECharacteristic::PROPERTY_NOTIFY);
  subscription=new BLE2902();
  outputChar->addDescriptor(subscription);
  BLECharacteristic *input=service->createCharacteristic(WRITE_ID,
      BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR);
  input->setCallbacks(new InputEvents());
  service->start();
  auto adv=BLEDevice::getAdvertising();
  adv->addServiceUUID(SERVICE_ID);
  adv->setScanResponse(true);
  adv->start();
  wifi.begin(DEVICE_NAME, sendText);
}

void loop() {
  if(restartAdv.exchange(false)) {
    delay(100);
    if(!connected) BLEDevice::startAdvertising();
  }
  if(radar.update(12)) {
    radarActive=true; lastFrame=millis();
    float v;
    if(radar.getHeartRate(v)) hr.add(v);
    if(radar.getBreathRate(v)) rr.add(v);
    if(radar.getDistance(v)) rangeReading.add(v);
  }
  static String usb;
  while(Serial.available()) {
    char c=Serial.read();
    if(c=='\n' || c=='\r') { command(usb); usb=""; }
    else if(usb.length()<32) usb+=c;
  }
  char line[21];
  if(xQueueReceive(commands,line,0)==pdTRUE) command(String(line));
  wifi.loop(wifiCommand);
  if(streaming && millis()-lastReport>=1000) { lastReport=millis(); report(); }
  delay(1);
}
