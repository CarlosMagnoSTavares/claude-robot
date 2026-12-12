#include "commands.h"
#include "behavior.h"
#include "motors.h"
#include "pomo.h"
#include "presence.h"
#include "config.h"
#include "face.h"
#include "imu.h"
#include "netcfg.h"
#include "routine.h"
#include <WiFi.h>
#include <esp_sleep.h>
#include <esp_system.h>

static bool fail(JsonObject out, const char* error) {
  out["ok"] = false;
  out["error"] = error;
  return false;
}

static bool ok(JsonObject out) {
  out["ok"] = true;
  return true;
}

static bool cmdMove(JsonObjectConst in, JsonObject out) {
  const char* dir = in["dir"] | "";
  if (strlen(dir) != 1) return fail(out, "bad dir");
  const uint16_t ms = in["ms"] | 600;
  const uint8_t speed = in["speed"] | SPEED_DEFAULT;
  return behaviorMove(dir[0], ms, speed) ? ok(out) : fail(out, "bad dir");
}

static bool cmdFace(JsonObjectConst in, JsonObject out) {
  Expr e;
  if (!exprFromName(in["expr"] | "", e)) return fail(out, "bad expr");
  const uint32_t secs = constrain((int32_t)(in["secs"] | 0), 0, 600);
  faceClearMessage();
  faceSetExpr(e, secs * 1000UL);
  return ok(out);
}

static bool cmdLook(JsonObjectConst in, JsonObject out) {
  LookDir d;
  if (!lookFromName(in["dir"] | "", d)) return fail(out, "bad dir");
  faceLook(d, 3000);
  return ok(out);
}

static bool cmdMsg(JsonObjectConst in, JsonObject out) {
  JsonArrayConst arr = in["lines"];
  const char* lines[3];
  uint8_t n = 0;
  for (JsonVariantConst v : arr) {
    if (n == 3) break;
    lines[n++] = v | "";
  }
  if (!n) return fail(out, "no lines");
  faceShowMessage(lines, n, in["big"] | false, in["secs"] | 8);
  return ok(out);
}

// Why the chip last started: tells a crash or brownout from a normal power-up.
static const char* resetReason() {
  switch (esp_reset_reason()) {
    case ESP_RST_POWERON: return "power";
    case ESP_RST_SW: return "restart";
    case ESP_RST_PANIC: return "crash";
    case ESP_RST_INT_WDT:
    case ESP_RST_TASK_WDT:
    case ESP_RST_WDT: return "watchdog";
    case ESP_RST_BROWNOUT: return "brownout";
    case ESP_RST_DEEPSLEEP: return "deepsleep";
    case ESP_RST_EXT: return "reset-pin";
    case ESP_RST_USB: return "usb";
    default: return "other";
  }
}

static void fillStatus(JsonObject out) {
  const bool sta = WiFi.status() == WL_CONNECTED;
  out["ssid"] = sta ? WiFi.SSID() : String("");
  out["rssi"] = sta ? WiFi.RSSI() : 0;
  out["ip"] = sta ? WiFi.localIP().toString() : WiFi.softAPIP().toString();
  out["level"] = levelName(behaviorLevel());
  out["uptime_s"] = millis() / 1000;
  out["reset"] = resetReason();
  out["busy"] = behaviorBusy();
  out["face"] = exprName(faceExpr());
  char clock[6] = "";
  out["time"] = routineClock(clock) ? clock : "";
  out["routine"] = routineModeName(routineCurrent());
  out["held"] = behaviorPickedUp();
  out["imu"] = imuPresent();
  out["here"] = presenceHere();
  out["near"] = presenceNear();
  out["ble"] = presenceActive();
  const PomoAt pomo = pomoNow();
  out["pomo"] = pomo.phase == PomoPhase::Focus ? "focus" : pomo.phase == PomoPhase::Break ? "break" : "";
  if (pomo.phase != PomoPhase::Off) {
    out["pomo_left"] = pomo.leftS;
    out["pomo_cycle"] = pomo.cycle;
  }
  JsonArray nets = out["nets"].to<JsonArray>();
  for (uint8_t i = 0; i < netCount(); i++) nets.add(netSsid(i));
}

static bool cmdWifiList(JsonObject out) {
  JsonArray nets = out["nets"].to<JsonArray>();
  for (uint8_t i = 0; i < netCount(); i++) nets.add<JsonObject>()["ssid"] = netSsid(i);
  out["current"] = WiFi.status() == WL_CONNECTED ? WiFi.SSID() : String("");
  return ok(out);
}

static bool cmdWifiAdd(JsonObjectConst in, JsonObject out) {
  switch (netAdd(in["ssid"] | "", in["pass"] | "")) {
    case NET_OK: return ok(out);
    case NET_FULL: return fail(out, "list full");
    default: return fail(out, "invalid network");
  }
}

static uint32_t rebootAt = 0;
static uint32_t powerOffAt = 0;

// Deep sleep with no wake source: only the power switch, a USB replug or RST wake it.
static void powerOff() {
  motorsPark();
  faceOff();
  WiFi.disconnect(true);
  esp_deep_sleep_start();
}

void commandsLoop() {
  if (rebootAt && (int32_t)(millis() - rebootAt) >= 0) ESP.restart();
  if (powerOffAt && (int32_t)(millis() - powerOffAt) >= 0) powerOff();
}

bool commandHandle(JsonObjectConst in, JsonObject out) {
  const char* t = in["t"] | "";
  if (strcmp(t, "status") == 0) {
    fillStatus(out);
    return ok(out);
  }
  if (strcmp(t, "time") == 0) {  // from the hotspot page: not an interaction
    return routineSetEpoch(in["epoch"] | 0) ? ok(out) : fail(out, "bad epoch");
  }
  behaviorNoteActivity();
  if (strcmp(t, "attn") != 0) behaviorAttentionClear();
  if (strcmp(t, "move") == 0) return cmdMove(in, out);
  if (strcmp(t, "stop") == 0) { behaviorStop(); return ok(out); }
  if (strcmp(t, "face") == 0) return cmdFace(in, out);
  if (strcmp(t, "look") == 0) return cmdLook(in, out);
  if (strcmp(t, "msg") == 0) return cmdMsg(in, out);
  if (strcmp(t, "attn") == 0) { behaviorAttention(in["text"] | ""); return ok(out); }
  if (strcmp(t, "attn_clear") == 0) { behaviorAttentionClear(); return ok(out); }
  if (strcmp(t, "trick") == 0) {
    return behaviorTrick(in["name"] | "") ? ok(out) : fail(out, "bad trick");
  }
  if (strcmp(t, "level") == 0) {
    Level l;
    if (!levelFromName(in["level"] | "", l)) return fail(out, "bad level");
    behaviorSetLevel(l);
    return ok(out);
  }
  if (strcmp(t, "event") == 0) {
    return behaviorEvent(in["e"] | "") ? ok(out) : fail(out, "bad event");
  }
  if (strcmp(t, "wifi_list") == 0) return cmdWifiList(out);
  if (strcmp(t, "wifi_add") == 0) return cmdWifiAdd(in, out);
  if (strcmp(t, "wifi_remove") == 0) {
    return netRemove(in["ssid"] | "") ? ok(out) : fail(out, "not found");
  }
  if (strcmp(t, "mouth") == 0) {
    const char* m = in["mode"] | "";
    if (strcmp(m, "on") == 0) faceSetMouth(Mouth::On);
    else if (strcmp(m, "talk") == 0) faceSetMouth(Mouth::Talk);
    else if (strcmp(m, "off") == 0) faceSetMouth(Mouth::Off);
    else return fail(out, "bad mode");
    return ok(out);
  }
  if (strcmp(t, "pomo") == 0) {
    pomoStart(constrain((int)(in["focus"] | 25), 1, 90), constrain((int)(in["brk"] | 5), 1, 30),
              constrain((int)(in["cycles"] | 4), 1, 8));
    return ok(out);
  }
  if (strcmp(t, "pomo_stop") == 0) {
    pomoStop();
    return ok(out);
  }
  if (strcmp(t, "poweroff") == 0) {
    behaviorStop();
    faceSetExpr(Expr::Sleepy, 0);
    powerOffAt = millis() + 2500;  // reply goes out, sleepy eyes while the phone says bye
    return ok(out);
  }
  if (strcmp(t, "reboot") == 0) {
    behaviorStop();
    rebootAt = millis() + 800;  // let the reply go out first
    return ok(out);
  }
  return fail(out, "unknown command");
}
