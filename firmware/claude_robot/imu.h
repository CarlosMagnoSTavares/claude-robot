#pragma once
#include <Arduino.h>

// Optional MPU-6050 / MPU-6500 (GY-521) on the OLED's I2C bus. Absent = no-op.
void imuInit();  // after faceInit (Wire is up)
void imuUpdate();
bool imuPresent();
