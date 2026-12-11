#pragma once
#include <Arduino.h>

constexpr uint8_t NET_MAX = 5;

enum NetResult : uint8_t { NET_OK, NET_FULL, NET_INVALID };

void netInit();  // loads saved networks; seeds SEED_SSID when the list is empty
uint8_t netCount();
const char* netSsid(uint8_t i);
NetResult netAdd(const char* ssid, const char* pass);  // existing SSID: updates password
bool netRemove(const char* ssid);
// Scans and joins the strongest saved network. Keeps the face animating while waiting.
bool netJoinBest(uint32_t timeoutMs);
