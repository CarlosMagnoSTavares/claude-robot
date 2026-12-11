#include "portal.h"
#include "commands.h"
#include "config.h"
#include "face.h"
#include "portal_page.h"
#include <DNSServer.h>
#include <WebServer.h>
#include <WiFi.h>

static WebServer server(80);
static DNSServer dns;
static bool running = false;
static bool routesReady = false;

static void sendCmd() {
  const String& body = server.arg("plain");
  if (body.length() > 1024) {
    server.send(413, "application/json", "{\"ok\":false,\"error\":\"too large\"}");
    return;
  }
  JsonDocument in;
  if (deserializeJson(in, body) || !in.is<JsonObject>()) {
    server.send(400, "application/json", "{\"ok\":false,\"error\":\"bad json\"}");
    return;
  }
  JsonDocument out;
  commandHandle(in.as<JsonObjectConst>(), out.to<JsonObject>());
  String reply;
  serializeJson(out, reply);
  server.send(200, "application/json", reply);
}

static void setupRoutes() {
  server.on("/", HTTP_GET, [] { server.send_P(200, "text/html", PAGE_HTML); });
  server.on("/app.css", HTTP_GET, [] { server.send_P(200, "text/css", PAGE_CSS); });
  server.on("/app.js", HTTP_GET, [] { server.send_P(200, "application/javascript", PAGE_JS); });
  server.on("/cmd", HTTP_POST, sendCmd);
  // Captive portal: anything else goes to the page.
  server.onNotFound([] {
    server.sendHeader("Location", "http://192.168.4.1/");
    server.send(302, "text/plain", "");
  });
  routesReady = true;
}

void portalStart() {
  if (running) return;
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAP(AP_SSID);
  WiFi.setTxPower(WIFI_POWER_8_5dBm);
  dns.start(53, "*", WiFi.softAPIP());
  if (!routesReady) setupRoutes();
  server.begin();
  running = true;
  faceSetCaption("Setup: Desktop-Robot", 0);
}

void portalStop() {
  if (!running) return;
  server.stop();
  dns.stop();
  WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_STA);
  running = false;
  faceSetCaption("", 0);
}

void portalLoop() {
  if (!running) return;
  dns.processNextRequest();
  server.handleClient();
}

bool portalRunning() { return running; }
uint8_t portalClients() { return running ? WiFi.softAPgetStationNum() : 0; }
