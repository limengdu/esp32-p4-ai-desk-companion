/* SPDX-License-Identifier: MIT */
#include "bridge_internal.h"
#include "generated_defaults.h"

#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "nvs.h"
#include "nvs_flash.h"
#include <stdio.h>
#include <string.h>

static const char *TAG = "tt_cfg";
static const char *NVS_NS = "tuantuan";

static SemaphoreHandle_t s_cfg_mu = NULL;
static tt_config_t s_cfg;

static void copy_str(char *dst, size_t dst_sz, const char *src) {
  if (dst_sz == 0) return;
  if (!src) {
    dst[0] = '\0';
    return;
  }
  size_t len = strnlen(src, dst_sz - 1);
  memcpy(dst, src, len);
  dst[len] = '\0';
}

static void read_nvs_str(nvs_handle_t h, const char *key, char *dst, size_t dst_sz) {
  size_t len = dst_sz;
  if (nvs_get_str(h, key, dst, &len) != ESP_OK) {
    /* Keep existing default value on missing key. */
    dst[dst_sz - 1] = '\0';
  }
}

void tt_cfg_init(void) {
  if (!s_cfg_mu) {
    s_cfg_mu = xSemaphoreCreateMutex();
  }
  esp_err_t err = nvs_flash_init();
  if (err == ESP_ERR_NVS_NO_FREE_PAGES || err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
    ESP_LOGW(TAG, "erasing NVS partition (%s)", esp_err_to_name(err));
    nvs_flash_erase();
    err = nvs_flash_init();
  }
  if (err != ESP_OK) {
    ESP_LOGE(TAG, "nvs_flash_init failed: %s", esp_err_to_name(err));
  }

  xSemaphoreTake(s_cfg_mu, portMAX_DELAY);
  memset(&s_cfg, 0, sizeof(s_cfg));
  copy_str(s_cfg.bridge_host, sizeof(s_cfg.bridge_host), DEFAULT_BRIDGE_HOST);
  s_cfg.bridge_port = (uint16_t)DEFAULT_BRIDGE_PORT;
  copy_str(s_cfg.token, sizeof(s_cfg.token), DEFAULT_COMPANION_TOKEN);
  copy_str(s_cfg.wifi_ssid, sizeof(s_cfg.wifi_ssid), DEFAULT_WIFI_SSID);
  copy_str(s_cfg.wifi_pass, sizeof(s_cfg.wifi_pass), DEFAULT_WIFI_PASSWORD);
  s_cfg.brightness = 85;
  s_cfg.volume = 80;
  s_cfg.light_mode = 0;
  s_cfg.yaw_center = 0;

  nvs_handle_t h = 0;
  if (nvs_open(NVS_NS, NVS_READONLY, &h) == ESP_OK) {
    read_nvs_str(h, "bridge_host", s_cfg.bridge_host, sizeof(s_cfg.bridge_host));
    uint16_t port = 0;
    if (nvs_get_u16(h, "bridge_port", &port) == ESP_OK && port > 0) {
      s_cfg.bridge_port = port;
    }
    read_nvs_str(h, "token", s_cfg.token, sizeof(s_cfg.token));
    read_nvs_str(h, "wifi_ssid", s_cfg.wifi_ssid, sizeof(s_cfg.wifi_ssid));
    read_nvs_str(h, "wifi_pass", s_cfg.wifi_pass, sizeof(s_cfg.wifi_pass));
    uint8_t br = 0;
    if (nvs_get_u8(h, "brightness", &br) == ESP_OK) {
      s_cfg.brightness = br > 100 ? 100 : br;
    }
    int8_t vol = 0;
    if (nvs_get_i8(h, "volume", &vol) == ESP_OK) {
      if (vol < -100) vol = -100;
      if (vol > 100) vol = 100;
      s_cfg.volume = vol;
    }
    uint8_t lm = 0;
    if (nvs_get_u8(h, "light_mode", &lm) == ESP_OK && lm <= 17) {
      s_cfg.light_mode = lm;
    }
    int16_t yc = 0;
    if (nvs_get_i16(h, "yaw_center", &yc) == ESP_OK && yc >= 340 && yc <= 690) {
      s_cfg.yaw_center = yc;
    }
    nvs_close(h);
  }
  xSemaphoreGive(s_cfg_mu);

  ESP_LOGI(TAG,
           "config loaded (host=%s port=%u ssid_set=%d token_set=%d br=%u vol=%d light=%u yaw_center=%d)",
           s_cfg.bridge_host, (unsigned)s_cfg.bridge_port,
           s_cfg.wifi_ssid[0] != '\0', s_cfg.token[0] != '\0',
           (unsigned)s_cfg.brightness, (int)s_cfg.volume,
           (unsigned)s_cfg.light_mode, (int)s_cfg.yaw_center);
}

void tt_cfg_get(tt_config_t *out) {
  if (!out || !s_cfg_mu) return;
  xSemaphoreTake(s_cfg_mu, portMAX_DELAY);
  *out = s_cfg;
  xSemaphoreGive(s_cfg_mu);
}

void tt_cfg_set_wifi(const char *ssid, const char *pass) {
  if (!s_cfg_mu) return;
  xSemaphoreTake(s_cfg_mu, portMAX_DELAY);
  copy_str(s_cfg.wifi_ssid, sizeof(s_cfg.wifi_ssid), ssid);
  copy_str(s_cfg.wifi_pass, sizeof(s_cfg.wifi_pass), pass);
  nvs_handle_t h = 0;
  if (nvs_open(NVS_NS, NVS_READWRITE, &h) == ESP_OK) {
    nvs_set_str(h, "wifi_ssid", s_cfg.wifi_ssid);
    nvs_set_str(h, "wifi_pass", s_cfg.wifi_pass);
    nvs_commit(h);
    nvs_close(h);
  }
  xSemaphoreGive(s_cfg_mu);
}

void tt_cfg_set_bridge(const char *host, uint16_t port) {
  if (!s_cfg_mu || !host || host[0] == '\0') return;
  xSemaphoreTake(s_cfg_mu, portMAX_DELAY);
  copy_str(s_cfg.bridge_host, sizeof(s_cfg.bridge_host), host);
  if (port > 0) s_cfg.bridge_port = port;
  nvs_handle_t h = 0;
  if (nvs_open(NVS_NS, NVS_READWRITE, &h) == ESP_OK) {
    nvs_set_str(h, "bridge_host", s_cfg.bridge_host);
    nvs_set_u16(h, "bridge_port", s_cfg.bridge_port);
    nvs_commit(h);
    nvs_close(h);
  }
  xSemaphoreGive(s_cfg_mu);
}

void tt_cfg_set_brightness(uint8_t level) {
  if (!s_cfg_mu) return;
  if (level > 100) level = 100;
  xSemaphoreTake(s_cfg_mu, portMAX_DELAY);
  s_cfg.brightness = level;
  nvs_handle_t h = 0;
  if (nvs_open(NVS_NS, NVS_READWRITE, &h) == ESP_OK) {
    nvs_set_u8(h, "brightness", s_cfg.brightness);
    nvs_commit(h);
    nvs_close(h);
  }
  xSemaphoreGive(s_cfg_mu);
}

void tt_cfg_set_volume(int8_t signed_vol) {
  if (!s_cfg_mu) return;
  if (signed_vol < -100) signed_vol = -100;
  if (signed_vol > 100) signed_vol = 100;
  xSemaphoreTake(s_cfg_mu, portMAX_DELAY);
  s_cfg.volume = signed_vol;
  nvs_handle_t h = 0;
  if (nvs_open(NVS_NS, NVS_READWRITE, &h) == ESP_OK) {
    nvs_set_i8(h, "volume", s_cfg.volume);
    nvs_commit(h);
    nvs_close(h);
  }
  xSemaphoreGive(s_cfg_mu);
}

void tt_cfg_set_light_mode(uint8_t mode) {
  if (!s_cfg_mu) return;
  if (mode > 17) mode = 0;
  xSemaphoreTake(s_cfg_mu, portMAX_DELAY);
  s_cfg.light_mode = mode;
  nvs_handle_t h = 0;
  if (nvs_open(NVS_NS, NVS_READWRITE, &h) == ESP_OK) {
    nvs_set_u8(h, "light_mode", s_cfg.light_mode);
    nvs_commit(h);
    nvs_close(h);
  }
  xSemaphoreGive(s_cfg_mu);
}

void tt_cfg_set_yaw_center(int16_t center) {
  if (!s_cfg_mu) return;
  if (center != 0 && (center < 340 || center > 690)) return;
  xSemaphoreTake(s_cfg_mu, portMAX_DELAY);
  s_cfg.yaw_center = center;
  nvs_handle_t h = 0;
  if (nvs_open(NVS_NS, NVS_READWRITE, &h) == ESP_OK) {
    nvs_set_i16(h, "yaw_center", s_cfg.yaw_center);
    nvs_commit(h);
    nvs_close(h);
  }
  xSemaphoreGive(s_cfg_mu);
}
