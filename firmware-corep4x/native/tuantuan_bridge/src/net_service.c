/* SPDX-License-Identifier: MIT */
#include "bridge_internal.h"

#include "esp_event.h"
#include "esp_heap_caps.h"
#include "esp_hosted.h"
#include "esp_log.h"
#include "esp_netif.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/event_groups.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static const char *TAG = "tt_net";

#define BIT_SCAN_REQ (1u << 0)
#define BIT_CONN_REQ (1u << 1)

static SemaphoreHandle_t s_net_mu = NULL;
static EventGroupHandle_t s_net_cmd = NULL;

static char s_state[16] = "init";
static char s_ssid[TT_SSID_MAX] = "";
static char s_ip[TT_IP_MAX] = "";
static int s_rssi = 0;
static bool s_online = false;
static bool s_scanning = false;
static char s_scan_json[TT_SCAN_JSON_MAX] = "[]";
static uint32_t s_scan_rev = 0;

static char s_req_ssid[TT_SSID_MAX] = "";
static char s_req_pass[TT_PASS_MAX] = "";
static volatile bool s_wifi_ready = false;
static volatile bool s_got_ip = false;
static volatile bool s_disconnected = false;

static void copy_str(char *dst, uint32_t dst_sz, const char *src) {
  if (dst_sz == 0) return;
  size_t len = src ? strnlen(src, (size_t)dst_sz - 1) : 0;
  if (len > 0) memcpy(dst, src, len);
  dst[len] = '\0';
}

static void set_state(const char *st, const char *ip, bool online) {
  xSemaphoreTake(s_net_mu, portMAX_DELAY);
  copy_str(s_state, sizeof(s_state), st);
  if (ip) copy_str(s_ip, sizeof(s_ip), ip);
  s_online = online;
  if (!online) s_rssi = 0;
  xSemaphoreGive(s_net_mu);
}

static void on_net_event(void *arg, esp_event_base_t base, int32_t id, void *data) {
  (void)arg;
  if (base == WIFI_EVENT) {
    if (id == WIFI_EVENT_STA_CONNECTED) {
      xSemaphoreTake(s_net_mu, portMAX_DELAY);
      copy_str(s_state, sizeof(s_state), "dhcp");
      xSemaphoreGive(s_net_mu);
    } else if (id == WIFI_EVENT_STA_DISCONNECTED) {
      s_got_ip = false;
      s_disconnected = true;
      set_state("offline", "", false);
    }
  } else if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP) {
    const ip_event_got_ip_t *ev = (const ip_event_got_ip_t *)data;
    char ip_buf[TT_IP_MAX];
    snprintf(ip_buf, sizeof(ip_buf), IPSTR, IP2STR(&ev->ip_info.ip));
    s_got_ip = true;
    s_disconnected = false;
    set_state("online", ip_buf, true);
    ESP_LOGI(TAG, "Wi-Fi connected, IP=%s", ip_buf);
    tt_sync_trigger_now();
  }
}

static size_t append_json_escaped(char *out, size_t pos, size_t cap, const char *src) {
  for (size_t i = 0; src[i] != '\0' && pos + 6 < cap; i++) {
    unsigned char c = (unsigned char)src[i];
    if (c == '"' || c == '\\') {
      out[pos++] = '\\';
      out[pos++] = (char)c;
    } else if (c >= 0x20 && c < 0x7f) {
      out[pos++] = (char)c;
    } else if (c >= 0x80) {
      out[pos++] = (char)c;
    }
  }
  return pos;
}

static int cmp_ap_rssi(const void *a, const void *b) {
  const wifi_ap_record_t *pa = (const wifi_ap_record_t *)a;
  const wifi_ap_record_t *pb = (const wifi_ap_record_t *)b;
  return (int)pb->rssi - (int)pa->rssi;
}

static void do_scan(void) {
  xSemaphoreTake(s_net_mu, portMAX_DELAY);
  s_scanning = true;
  xSemaphoreGive(s_net_mu);

  wifi_scan_config_t sc = {0};
  sc.show_hidden = false;
  sc.scan_type = WIFI_SCAN_TYPE_ACTIVE;
  esp_err_t err = esp_wifi_scan_start(&sc, true);

  char *buf = heap_caps_malloc(TT_SCAN_JSON_MAX, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
  wifi_ap_record_t *aps = heap_caps_malloc(sizeof(wifi_ap_record_t) * 40, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
  if (!buf || !aps) {
    if (buf) free(buf);
    if (aps) free(aps);
    ESP_LOGE(TAG, "failed to allocate PSRAM scan buffers");
    xSemaphoreTake(s_net_mu, portMAX_DELAY);
    s_scanning = false;
    xSemaphoreGive(s_net_mu);
    return;
  }

  size_t pos = 0;
  buf[pos++] = '[';

  if (err == ESP_OK) {
    uint16_t count = 40;
    if (esp_wifi_scan_get_ap_records(&count, aps) == ESP_OK && count > 0) {
      qsort(aps, count, sizeof(aps[0]), cmp_ap_rssi);
      int emitted = 0;
      for (uint16_t i = 0; i < count && emitted < 30; i++) {
        const char *name = (const char *)aps[i].ssid;
        if (name[0] == '\0') continue;
        bool dup = false;
        for (uint16_t j = 0; j < i; j++) {
          if (strcmp((const char *)aps[j].ssid, name) == 0) {
            dup = true;
            break;
          }
        }
        if (dup) continue;
        if (pos + 96 >= TT_SCAN_JSON_MAX) break;
        if (emitted > 0) buf[pos++] = ',';
        pos += (size_t)snprintf(buf + pos, TT_SCAN_JSON_MAX - pos, "{\"s\":\"");
        pos = append_json_escaped(buf, pos, TT_SCAN_JSON_MAX, name);
        pos += (size_t)snprintf(buf + pos, TT_SCAN_JSON_MAX - pos,
                                "\",\"r\":%d,\"a\":%d}",
                                (int)aps[i].rssi,
                                aps[i].authmode == WIFI_AUTH_OPEN ? 0 : 1);
        emitted++;
      }
    }
  } else {
    ESP_LOGW(TAG, "esp_wifi_scan_start failed: %s", esp_err_to_name(err));
  }
  if (pos + 2 <= TT_SCAN_JSON_MAX) {
    buf[pos++] = ']';
    buf[pos] = '\0';
  }

  xSemaphoreTake(s_net_mu, portMAX_DELAY);
  copy_str(s_scan_json, sizeof(s_scan_json), buf);
  s_scan_rev++;
  s_scanning = false;
  xSemaphoreGive(s_net_mu);

  free(buf);
  free(aps);
}

static void apply_sta_connect(const char *ssid, const char *pass) {
  if (!ssid || ssid[0] == '\0') {
    set_state("unconfigured", "", false);
    return;
  }
  wifi_config_t cfg = {0};
  copy_str((char *)cfg.sta.ssid, sizeof(cfg.sta.ssid), ssid);
  if (pass) copy_str((char *)cfg.sta.password, sizeof(cfg.sta.password), pass);
  cfg.sta.threshold.authmode =
      (pass && pass[0] != '\0') ? WIFI_AUTH_WPA_PSK : WIFI_AUTH_OPEN;
  cfg.sta.pmf_cfg.capable = true;
  cfg.sta.pmf_cfg.required = false;

  xSemaphoreTake(s_net_mu, portMAX_DELAY);
  copy_str(s_ssid, sizeof(s_ssid), ssid);
  copy_str(s_state, sizeof(s_state), "connecting");
  s_online = false;
  xSemaphoreGive(s_net_mu);

  s_disconnected = false;
  esp_wifi_disconnect();
  esp_err_t err = esp_wifi_set_config(WIFI_IF_STA, &cfg);
  if (err != ESP_OK) {
    ESP_LOGW(TAG, "esp_wifi_set_config failed: %s", esp_err_to_name(err));
    set_state("error", "", false);
    return;
  }
  err = esp_wifi_connect();
  if (err != ESP_OK) {
    ESP_LOGW(TAG, "esp_wifi_connect failed: %s", esp_err_to_name(err));
    set_state("error", "", false);
  }
}

static bool init_wifi_stack(void) {
  esp_err_t ret = esp_netif_init();
  if (ret != ESP_OK && ret != ESP_ERR_INVALID_STATE) {
    ESP_LOGE(TAG, "esp_netif_init: %s", esp_err_to_name(ret));
    return false;
  }
  ret = esp_event_loop_create_default();
  if (ret != ESP_OK && ret != ESP_ERR_INVALID_STATE) {
    ESP_LOGE(TAG, "esp_event_loop_create_default: %s", esp_err_to_name(ret));
    return false;
  }
  if (!esp_netif_create_default_wifi_sta()) {
    ESP_LOGE(TAG, "esp_netif_create_default_wifi_sta failed");
    return false;
  }

  ESP_LOGI(TAG, "initializing ESP-Hosted A172 (SDIO 4-bit slot 1)...");
  ret = esp_hosted_init();
  if (ret != ESP_OK) {
    ESP_LOGE(TAG, "esp_hosted_init failed: %s", esp_err_to_name(ret));
    return false;
  }

  wifi_init_config_t wcfg = WIFI_INIT_CONFIG_DEFAULT();
  wcfg.dynamic_rx_buf_num = 32;
  wcfg.dynamic_tx_buf_num = 32;
  wcfg.static_rx_buf_num = 12;
  ret = esp_wifi_init(&wcfg);
  if (ret != ESP_OK && ret != ESP_ERR_WIFI_INIT_STATE) {
    ESP_LOGE(TAG, "esp_wifi_init failed: %s", esp_err_to_name(ret));
    return false;
  }

  esp_event_handler_register(WIFI_EVENT, ESP_EVENT_ANY_ID, on_net_event, NULL);
  esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, on_net_event, NULL);

  ret = esp_wifi_set_mode(WIFI_MODE_STA);
  if (ret != ESP_OK) {
    ESP_LOGE(TAG, "esp_wifi_set_mode failed: %s", esp_err_to_name(ret));
    return false;
  }
  ret = esp_wifi_start();
  if (ret != ESP_OK) {
    ESP_LOGE(TAG, "esp_wifi_start failed: %s", esp_err_to_name(ret));
    return false;
  }
  return true;
}

static void net_task(void *arg) {
  (void)arg;
  set_state("init", "", false);

  if (!init_wifi_stack()) {
    set_state("hw_error", "", false);
    vTaskDelete(NULL);
    return;
  }
  s_wifi_ready = true;

  tt_config_t cfg;
  tt_cfg_get(&cfg);
  if (cfg.wifi_ssid[0] != '\0') {
    apply_sta_connect(cfg.wifi_ssid, cfg.wifi_pass);
  } else {
    wifi_config_t saved = {0};
    if (esp_wifi_get_config(WIFI_IF_STA, &saved) == ESP_OK &&
        saved.sta.ssid[0] != '\0') {
      ESP_LOGI(TAG, "using Wi-Fi credentials saved in driver NVS");
      apply_sta_connect((const char *)saved.sta.ssid,
                        (const char *)saved.sta.password);
    } else {
      set_state("unconfigured", "", false);
    }
  }

  TickType_t last_retry = xTaskGetTickCount();
  TickType_t last_rssi = last_retry;
  uint32_t retry_ms = 5000;

  for (;;) {
    EventBits_t bits = xEventGroupWaitBits(
        s_net_cmd, BIT_SCAN_REQ | BIT_CONN_REQ, pdTRUE, pdFALSE,
        pdMS_TO_TICKS(1000));

    if (bits & BIT_CONN_REQ) {
      char ssid[TT_SSID_MAX];
      char pass[TT_PASS_MAX];
      xSemaphoreTake(s_net_mu, portMAX_DELAY);
      copy_str(ssid, sizeof(ssid), s_req_ssid);
      copy_str(pass, sizeof(pass), s_req_pass);
      xSemaphoreGive(s_net_mu);
      tt_cfg_set_wifi(ssid, pass);
      retry_ms = 5000;
      last_retry = xTaskGetTickCount();
      apply_sta_connect(ssid, pass);
    }

    if (bits & BIT_SCAN_REQ) {
      do_scan();
    }

    TickType_t now = xTaskGetTickCount();
    if (s_got_ip && (now - last_rssi) >= pdMS_TO_TICKS(5000)) {
      last_rssi = now;
      wifi_ap_record_t ap = {0};
      if (esp_wifi_sta_get_ap_info(&ap) == ESP_OK) {
        xSemaphoreTake(s_net_mu, portMAX_DELAY);
        s_rssi = ap.rssi;
        copy_str(s_ssid, sizeof(s_ssid), (const char *)ap.ssid);
        xSemaphoreGive(s_net_mu);
      }
    }

    if (s_disconnected && !s_got_ip &&
        (now - last_retry) >= pdMS_TO_TICKS(retry_ms)) {
      last_retry = now;
      tt_cfg_get(&cfg);
      if (cfg.wifi_ssid[0] != '\0') {
        ESP_LOGI(TAG, "reconnecting Wi-Fi (backoff=%ums)", (unsigned)retry_ms);
        apply_sta_connect(cfg.wifi_ssid, cfg.wifi_pass);
      }
      if (retry_ms < 30000) retry_ms += 5000;
    }
  }
}

void tt_net_start(void) {
  if (!s_net_mu) s_net_mu = xSemaphoreCreateMutex();
  if (!s_net_cmd) s_net_cmd = xEventGroupCreate();
  xTaskCreatePinnedToCore(net_task, "tuantuan_net", 8192, NULL, 3, NULL, 1);
}

void tt_net_request_scan(void) {
  if (s_net_cmd && s_wifi_ready) {
    xEventGroupSetBits(s_net_cmd, BIT_SCAN_REQ);
  }
}

void tt_net_request_connect(const char *ssid, const char *pass) {
  if (!s_net_mu || !s_net_cmd) return;
  xSemaphoreTake(s_net_mu, portMAX_DELAY);
  copy_str(s_req_ssid, sizeof(s_req_ssid), ssid);
  copy_str(s_req_pass, sizeof(s_req_pass), pass);
  xSemaphoreGive(s_net_mu);
  xEventGroupSetBits(s_net_cmd, BIT_CONN_REQ);
}

bool tt_net_is_online(void) {
  if (!s_net_mu) return false;
  xSemaphoreTake(s_net_mu, portMAX_DELAY);
  bool online = s_online;
  xSemaphoreGive(s_net_mu);
  return online;
}

void tt_net_snapshot(char *state, uint32_t state_sz,
                     char *ssid, uint32_t ssid_sz,
                     char *ip, uint32_t ip_sz,
                     int *rssi,
                     char *scan_json, uint32_t scan_sz,
                     uint32_t known_scan_rev,
                     uint32_t *scan_rev,
                     bool *scanning) {
  if (!s_net_mu) return;
  xSemaphoreTake(s_net_mu, portMAX_DELAY);
  copy_str(state, state_sz, s_state);
  copy_str(ssid, ssid_sz, s_ssid);
  copy_str(ip, ip_sz, s_ip);
  *rssi = s_rssi;
  if (scan_json && s_scan_rev != known_scan_rev) {
    copy_str(scan_json, scan_sz, s_scan_json);
  }
  *scan_rev = s_scan_rev;
  *scanning = s_scanning;
  xSemaphoreGive(s_net_mu);
}
