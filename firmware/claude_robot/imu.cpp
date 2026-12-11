#include "imu.h"
#include "behavior.h"
#include "pickup_rules.h"
#include "relay_client.h"
#include <Wire.h>

constexpr uint8_t REG_CONFIG = 0x1A;        // digital low-pass filter
constexpr uint8_t REG_ACCEL_CONFIG = 0x1C;  // 0 = +-2 g
constexpr uint8_t REG_ACCEL_OUT = 0x3B;
constexpr uint8_t REG_PWR_MGMT_1 = 0x6B;
constexpr int32_t LSB_PER_G = 16384;
constexpr uint32_t SAMPLE_MS = 20;

static uint8_t addr = 0;
static PickupDetector detector;
static uint32_t nextAt = 0;

static bool writeReg(uint8_t reg, uint8_t value) {
  Wire.beginTransmission(addr);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

void imuInit() {
  for (uint8_t a : {(uint8_t)0x68, (uint8_t)0x69}) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) { addr = a; break; }
  }
  if (!addr) {
    Serial.println("[imu] no MPU-6050: pick-up reactions off");
    return;
  }
  const bool ok = writeReg(REG_PWR_MGMT_1, 0x00) && writeReg(REG_CONFIG, 0x03) && writeReg(REG_ACCEL_CONFIG, 0x00);
  Serial.printf("[imu] MPU at 0x%02X %s\n", addr, ok ? "ready" : "not answering");
  if (!ok) addr = 0;
}

void imuUpdate() {
  if (!addr || (int32_t)(millis() - nextAt) < 0) return;
  nextAt = millis() + SAMPLE_MS;
  Wire.beginTransmission(addr);
  Wire.write(REG_ACCEL_OUT);
  if (Wire.endTransmission(false) != 0 || Wire.requestFrom(addr, (uint8_t)6) != 6) return;
  int mg[3];
  for (int& v : mg) {
    const int16_t raw = (int16_t)((Wire.read() << 8) | Wire.read());
    v = (int)((int32_t)raw * 1000 / LSB_PER_G);
  }
  const PickupEvent e = detector.update(mg[0], mg[1], mg[2], SAMPLE_MS, behaviorBusy());
  if (e == PickupEvent::None) return;
  behaviorPickup(e);
  relayNotifyStatus();  // let Claude and the voice page know right away
}

bool imuPresent() { return addr != 0; }
