#pragma once

// Firmware updates over Wi-Fi from the same network (scripts/ota.ps1), password protected.
void otaInit();  // once Wi-Fi is up
void otaLoop();
