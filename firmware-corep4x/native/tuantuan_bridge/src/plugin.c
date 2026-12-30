/* SPDX-License-Identifier: MIT */
#include "tuantuan_bridge_plugin.h"
#include "bridge_internal.h"

#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "m5_corep4x/bsp.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static const char *TAG = "tt_bridge";

static pocket_app *s_app = NULL;
static bool s_published_static = false;

static char s_last_wifi_state[16] = "";
static char s_last_wifi_ssid[TT_SSID_MAX] = "";
static char s_last_wifi_ip[TT_IP_MAX] = "";
static int s_last_wifi_rssi = -999;
static uint32_t s_last_scan_rev = 0;
static bool s_last_scanning = false;

static char s_last_sync_state[16] = "";
static uint32_t s_last_quotas_rev = 0;
static uint32_t s_last_work_rev = 0;
static bool s_last_syncing = false;

static uint8_t s_last_brightness = 255;
static int s_last_volume = -999;
static bool s_last_muted = false;
static bool s_published_audio_init = false;
static uint8_t s_last_light_mode = 255;
static char s_last_host[TT_HOST_MAX] = "";
static uint16_t s_last_port = 0;
static int8_t s_last_audible_vol = 80;

static char s_last_body_state[16] = "";
static char s_last_align_status[16] = "\x01"; /* force initial publish */
static bool s_last_lights_ready = false;
static bool s_published_lights_init = false;
static uint32_t s_last_touch_rev = 0;

static char *s_quotas_pub = NULL;
static char *s_work_pub = NULL;
static char *s_scan_pub = NULL;

static int64_t s_fps_window_us = 0;
static uint32_t s_fps_frames = 0;

static uint32_t hw_backlight(uint8_t percent) {
  /* Keep a dim visible floor so the user can always turn brightness back up. */
  if (percent == 0) return 2;
  return percent > 100 ? 100 : percent;
}

static void copy_str(char *dst, size_t dst_sz, const char *src) {
  if (dst_sz == 0) return;
  size_t len = src ? strnlen(src, dst_sz - 1) : 0;
  if (len > 0) memcpy(dst, src, len);
  dst[len] = '\0';
}

void tuantuan_bridge_init(void) {
  tt_cfg_init();
  tt_config_t cfg;
  tt_cfg_get(&cfg);
  m5_corep4x_backlight_set(hw_backlight(cfg.brightness));
  if (cfg.volume > 0) {
    s_last_audible_vol = cfg.volume;
  } else if (cfg.volume < 0) {
    s_last_audible_vol = (int8_t)(-cfg.volume);
  }

  s_quotas_pub = heap_caps_calloc(1, TT_QUOTAS_JSON_MAX, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
  s_work_pub = heap_caps_calloc(1, TT_WORK_JSON_MAX, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
  s_scan_pub = heap_caps_calloc(1, TT_SCAN_JSON_MAX, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);

  tt_audio_start();
  tt_body_start();
  tt_sync_start();
  tt_net_start();
  ESP_LOGI(TAG, "tuantuan bridge initialized");
}

void tuantuan_bridge_on_app_start(pocket_app *app) {
  s_app = app;
  s_fps_window_us = esp_timer_get_time();
  s_fps_frames = 0;
}

void tuantuan_bridge_before_frame(void *context) {
  (void)context;
  if (!s_published_static) {
    pocket_bridge_set_bool("hostAttached", true);
    s_published_static = true;
  }

  /* Track frame rate every second. */
  s_fps_frames++;
  int64_t now_us = esp_timer_get_time();
  if (now_us - s_fps_window_us >= 1000000) {
    double fps = (double)s_fps_frames * 1000000.0 / (double)(now_us - s_fps_window_us);
    char fps_text[16];
    snprintf(fps_text, sizeof(fps_text), "%.0f", fps);
    pocket_bridge_set_text("fpsText", fps_text);
    s_fps_window_us = now_us;
    s_fps_frames = 0;
  }

  tt_config_t cfg;
  tt_cfg_get(&cfg);
  if (cfg.brightness != s_last_brightness) {
    s_last_brightness = cfg.brightness;
    pocket_bridge_set_number("brightness", (double)cfg.brightness);
  }
  int eff_vol = cfg.volume > 0 ? (int)cfg.volume : 0;
  bool muted = cfg.volume <= 0;
  if (!s_published_audio_init || eff_vol != s_last_volume) {
    s_last_volume = eff_vol;
    pocket_bridge_set_number("volume", (double)eff_vol);
  }
  if (!s_published_audio_init || muted != s_last_muted) {
    s_last_muted = muted;
    pocket_bridge_set_bool("muted", muted);
  }
  s_published_audio_init = true;

  if (cfg.light_mode != s_last_light_mode) {
    s_last_light_mode = cfg.light_mode;
    pocket_bridge_set_number("lightMode", (double)cfg.light_mode);
  }
  if (strcmp(cfg.bridge_host, s_last_host) != 0) {
    copy_str(s_last_host, sizeof(s_last_host), cfg.bridge_host);
    pocket_bridge_set_text("bridgeHost", s_last_host);
  }
  if (cfg.bridge_port != s_last_port) {
    s_last_port = cfg.bridge_port;
    pocket_bridge_set_number("bridgePort", (double)s_last_port);
  }

  char bstate[16], astatus[16], tkind[20];
  bool lready = false;
  uint32_t trev = 0;
  tt_body_snapshot(bstate, sizeof(bstate), astatus, sizeof(astatus),
                   &lready, &trev, tkind, sizeof(tkind));
  if (strcmp(bstate, s_last_body_state) != 0) {
    copy_str(s_last_body_state, sizeof(s_last_body_state), bstate);
    pocket_bridge_set_text("bodyState", s_last_body_state);
  }
  if (strcmp(astatus, s_last_align_status) != 0) {
    copy_str(s_last_align_status, sizeof(s_last_align_status), astatus);
    pocket_bridge_set_text("alignStatus", s_last_align_status);
  }
  if (!s_published_lights_init || lready != s_last_lights_ready) {
    s_last_lights_ready = lready;
    s_published_lights_init = true;
    pocket_bridge_set_bool("lightsReady", lready);
  }
  if (trev != s_last_touch_rev) {
    s_last_touch_rev = trev;
    /* Publish kind before rev so JS observes matching event metadata. */
    pocket_bridge_set_text("headTouchKind", tkind);
    pocket_bridge_set_number("headTouchRev", (double)trev);
  }

  char wstate[16], wssid[TT_SSID_MAX], wip[TT_IP_MAX];
  int wrssi = 0;
  uint32_t scan_rev = 0;
  bool scanning = false;
  tt_net_snapshot(wstate, sizeof(wstate), wssid, sizeof(wssid), wip, sizeof(wip),
                  &wrssi, s_scan_pub, TT_SCAN_JSON_MAX, s_last_scan_rev, &scan_rev, &scanning);
  if (strcmp(wstate, s_last_wifi_state) != 0) {
    copy_str(s_last_wifi_state, sizeof(s_last_wifi_state), wstate);
    pocket_bridge_set_text("wifiState", s_last_wifi_state);
  }
  if (strcmp(wssid, s_last_wifi_ssid) != 0) {
    copy_str(s_last_wifi_ssid, sizeof(s_last_wifi_ssid), wssid);
    pocket_bridge_set_text("wifiSsid", s_last_wifi_ssid);
  }
  if (strcmp(wip, s_last_wifi_ip) != 0) {
    copy_str(s_last_wifi_ip, sizeof(s_last_wifi_ip), wip);
    pocket_bridge_set_text("wifiIp", s_last_wifi_ip);
  }
  if (wrssi != s_last_wifi_rssi) {
    s_last_wifi_rssi = wrssi;
    pocket_bridge_set_number("wifiRssi", (double)wrssi);
  }
  if (scanning != s_last_scanning) {
    s_last_scanning = scanning;
    pocket_bridge_set_bool("wifiScanning", scanning);
  }
  if (scan_rev != s_last_scan_rev && s_scan_pub) {
    s_last_scan_rev = scan_rev;
    pocket_bridge_set_text("wifiScanJson", s_scan_pub);
    pocket_bridge_set_number("wifiScanRev", (double)scan_rev);
  }

  char sstate[16];
  uint32_t qrev = 0, wrev = 0;
  bool syncing = false;
  tt_sync_snapshot(sstate, sizeof(sstate),
                   s_quotas_pub, TT_QUOTAS_JSON_MAX, s_last_quotas_rev, &qrev,
                   s_work_pub, TT_WORK_JSON_MAX, s_last_work_rev, &wrev,
                   &syncing);
  if (strcmp(sstate, s_last_sync_state) != 0) {
    copy_str(s_last_sync_state, sizeof(s_last_sync_state), sstate);
    pocket_bridge_set_text("syncState", s_last_sync_state);
  }
  if (syncing != s_last_syncing) {
    s_last_syncing = syncing;
    pocket_bridge_set_bool("syncing", syncing);
  }
  if (qrev != s_last_quotas_rev && s_quotas_pub) {
    s_last_quotas_rev = qrev;
    pocket_bridge_set_text("quotasJson", s_quotas_pub);
    pocket_bridge_set_number("quotasRev", (double)qrev);
  }
  if (wrev != s_last_work_rev && s_work_pub) {
    s_last_work_rev = wrev;
    pocket_bridge_set_text("workJson", s_work_pub);
    pocket_bridge_set_number("workRev", (double)wrev);
  }
}

static bool name_eq(const pocket_app_request *req, const char *lit) {
  size_t len = strlen(lit);
  return req->name_length == len && memcmp(req->name, lit, len) == 0;
}

void tuantuan_bridge_on_request(void *context,
                                const pocket_app_request *request) {
  (void)context;
  if (!request || !request->name) return;

  if (name_eq(request, "syncNow")) {
    tt_sync_trigger_now();
  } else if (name_eq(request, "setBrightness") && request->argc >= 1) {
    int v = (int)request->args[0];
    if (v < 0) v = 0;
    if (v > 100) v = 100;
    tt_cfg_set_brightness((uint8_t)v);
    m5_corep4x_backlight_set(hw_backlight((uint8_t)v));
  } else if (name_eq(request, "setVolume") && request->argc >= 1) {
    int v = (int)request->args[0];
    if (v < 0) v = 0;
    if (v > 100) v = 100;
    if (v > 0) s_last_audible_vol = (int8_t)v;
    tt_audio_set_volume((int8_t)(v > 0 ? v : 0), false, false);
  } else if (name_eq(request, "commitVolume") && request->argc >= 1) {
    int v = (int)request->args[0];
    if (v < 0) v = 0;
    if (v > 100) v = 100;
    if (v > 0) {
      s_last_audible_vol = (int8_t)v;
      tt_audio_set_volume((int8_t)v, true, true);
    } else {
      int8_t store = s_last_audible_vol > 0 ? (int8_t)(-s_last_audible_vol) : 0;
      tt_audio_set_volume(store, true, false);
    }
  } else if (name_eq(request, "toggleMute")) {
    tt_config_t cfg;
    tt_cfg_get(&cfg);
    if (cfg.volume > 0) {
      s_last_audible_vol = cfg.volume;
      tt_audio_set_volume((int8_t)(-cfg.volume), true, false);
    } else {
      int8_t restore = (cfg.volume < 0) ? (int8_t)(-cfg.volume) : (s_last_audible_vol > 0 ? s_last_audible_vol : 80);
      s_last_audible_vol = restore;
      tt_audio_set_volume(restore, true, true);
    }
  } else if (name_eq(request, "playChime") && request->argc >= 1) {
    int k = (int)request->args[0];
    if (k >= (int)TT_CHIME_WAITING && k <= (int)TT_CHIME_FINISHED) {
      tt_audio_play((tt_chime_t)k);
    }
  } else if (name_eq(request, "previewLight") && request->argc >= 1) {
    int m = (int)request->args[0];
    if (m >= 0 && m <= 17) tt_body_preview_light((uint8_t)m);
  } else if (name_eq(request, "touchLight")) {
    tt_body_touch_light();
  } else if (name_eq(request, "saveLight") && request->argc >= 1) {
    int m = (int)request->args[0];
    if (m >= 0 && m <= 17) tt_body_save_light((uint8_t)m);
  } else if (name_eq(request, "cancelLight")) {
    tt_body_cancel_light();
  } else if (name_eq(request, "servoBeginAlign")) {
    tt_body_begin_align();
  } else if (name_eq(request, "servoSaveAlign")) {
    tt_body_end_align(true);
  } else if (name_eq(request, "servoCancelAlign")) {
    tt_body_end_align(false);
  } else if (name_eq(request, "setPose") && request->argc >= 2) {
    tt_body_set_pose((float)request->args[0] / 10.0f,
                     (float)request->args[1] / 10.0f);
  } else if (name_eq(request, "wifiScan")) {
    tt_net_request_scan();
  } else if (name_eq(request, "wifiConnect")) {
    /* Format: "wifiConnect <ssid>\t<password>" */
    const char *payload = request->text + request->name_length;
    size_t remain = request->text_length - request->name_length;
    while (remain > 0 && *payload == ' ') {
      payload++;
      remain--;
    }
    char buf[TT_SSID_MAX + TT_PASS_MAX + 4];
    if (remain >= sizeof(buf)) remain = sizeof(buf) - 1;
    memcpy(buf, payload, remain);
    buf[remain] = '\0';
    char *tab = strchr(buf, '\t');
    const char *pass = "";
    if (tab) {
      *tab = '\0';
      pass = tab + 1;
    }
    if (buf[0] != '\0') {
      ESP_LOGI(TAG, "wifiConnect requested for SSID length=%u", (unsigned)strlen(buf));
      tt_net_request_connect(buf, pass);
    }
  } else if (name_eq(request, "setBridgeHost")) {
    const char *payload = request->text + request->name_length;
    size_t remain = request->text_length - request->name_length;
    while (remain > 0 && *payload == ' ') {
      payload++;
      remain--;
    }
    char host[TT_HOST_MAX];
    if (remain >= sizeof(host)) remain = sizeof(host) - 1;
    memcpy(host, payload, remain);
    host[remain] = '\0';
    tt_cfg_set_bridge(host, 0);
    tt_sync_trigger_now();
  } else if (name_eq(request, "reboot")) {
    ESP_LOGI(TAG, "reboot requested");
    esp_restart();
  }
  (void)s_app;
}
