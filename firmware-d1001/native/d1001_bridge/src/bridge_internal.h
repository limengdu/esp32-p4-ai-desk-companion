/* SPDX-License-Identifier: MIT */
#pragma once

#include <stdbool.h>
#include <stdint.h>

#define TT_HOST_MAX 64
#define TT_TOKEN_MAX 160
#define TT_SSID_MAX 33
#define TT_PASS_MAX 65
#define TT_IP_MAX 20
#define TT_SCAN_JSON_MAX 4096
#define TT_QUOTAS_JSON_MAX 15360
#define TT_WORK_JSON_MAX 8192

typedef struct {
  char bridge_host[TT_HOST_MAX];
  uint16_t bridge_port;
  char token[TT_TOKEN_MAX];
  char wifi_ssid[TT_SSID_MAX];
  char wifi_pass[TT_PASS_MAX];
  uint8_t brightness;
  int8_t volume; /* -100..100; negative stores muted audible level */
} tt_config_t;

typedef enum {
  TT_CHIME_WAITING = 1,
  TT_CHIME_FAILED = 2,
  TT_CHIME_FINISHED = 3,
} tt_chime_t;

void tt_cfg_init(void);
void tt_cfg_get(tt_config_t *out);
void tt_cfg_set_wifi(const char *ssid, const char *pass);
void tt_cfg_set_bridge(const char *host, uint16_t port);
void tt_cfg_set_brightness(uint8_t level, bool persist);
void tt_cfg_set_volume(int8_t signed_vol);

void tt_audio_start(void);
void tt_audio_set_volume(int8_t signed_vol, bool persist, bool preview);
void tt_audio_play(tt_chime_t kind);

void tt_net_start(void);
void tt_net_request_scan(void);
void tt_net_request_connect(const char *ssid, const char *pass);
bool tt_net_is_online(void);
void tt_net_snapshot(char *state, uint32_t state_sz,
                     char *ssid, uint32_t ssid_sz,
                     char *ip, uint32_t ip_sz,
                     int *rssi,
                     char *scan_json, uint32_t scan_sz,
                     uint32_t known_scan_rev,
                     uint32_t *scan_rev,
                     bool *scanning);

void tt_sync_start(void);
void tt_sync_trigger_now(void);
void tt_sync_snapshot(char *state, uint32_t state_sz,
                      char *quotas_json, uint32_t quotas_sz,
                      uint32_t known_qrev,
                      uint32_t *quotas_rev,
                      char *work_json, uint32_t work_sz,
                      uint32_t known_wrev,
                      uint32_t *work_rev,
                      bool *syncing);
