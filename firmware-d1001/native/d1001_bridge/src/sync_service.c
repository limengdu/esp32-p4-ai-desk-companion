/* SPDX-License-Identifier: MIT */
#include "bridge_internal.h"

#include "esp_heap_caps.h"
#include "esp_http_client.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include <stdio.h>
#include <string.h>

static const char *TAG = "tt_sync";

#define QUOTA_INTERVAL_MS (15u * 60u * 1000u)
#define QUOTA_RETRY_MS (30u * 1000u)
#define WORK_INTERVAL_MS (2u * 1000u)

static SemaphoreHandle_t s_sync_mu = NULL;
static SemaphoreHandle_t s_wake_sem = NULL;

static char s_state[16] = "loading";
static char *s_quotas_json = NULL;
static uint32_t s_quotas_rev = 0;
static char *s_work_json = NULL;
static uint32_t s_work_rev = 0;
static bool s_syncing = false;
static volatile bool s_force_quota = false;

static void copy_str(char *dst, uint32_t dst_sz, const char *src) {
  if (dst_sz == 0) return;
  uint32_t i = 0;
  if (src) {
    while (i + 1 < dst_sz && src[i] != '\0') {
      dst[i] = src[i];
      i++;
    }
  }
  dst[i] = '\0';
}

typedef struct {
  char *buf;
  size_t cap;
  size_t len;
  bool overflow;
} http_buf_t;

static esp_err_t on_http_event(esp_http_client_event_t *evt) {
  http_buf_t *hb = (http_buf_t *)evt->user_data;
  if (!hb) return ESP_OK;
  if (evt->event_id == HTTP_EVENT_ON_DATA && evt->data && evt->data_len > 0) {
    size_t n = (size_t)evt->data_len;
    if (hb->len + n + 1 <= hb->cap) {
      memcpy(hb->buf + hb->len, evt->data, n);
      hb->len += n;
      hb->buf[hb->len] = '\0';
    } else {
      hb->overflow = true;
    }
  }
  return ESP_OK;
}

static int fetch_endpoint(const tt_config_t *cfg, const char *path,
                          char *out_buf, size_t out_cap, int timeout_ms) {
  char url[160];
  snprintf(url, sizeof(url), "http://%s:%u%s",
           cfg->bridge_host, (unsigned)cfg->bridge_port, path);

  char auth[TT_TOKEN_MAX + 16];
  snprintf(auth, sizeof(auth), "Bearer %s", cfg->token);

  http_buf_t hb = {
      .buf = out_buf,
      .cap = out_cap,
      .len = 0,
      .overflow = false,
  };
  out_buf[0] = '\0';

  esp_http_client_config_t hcfg = {0};
  hcfg.url = url;
  hcfg.method = HTTP_METHOD_GET;
  hcfg.timeout_ms = timeout_ms;
  hcfg.buffer_size = 2048;
  hcfg.event_handler = on_http_event;
  hcfg.user_data = &hb;

  esp_http_client_handle_t client = esp_http_client_init(&hcfg);
  if (!client) return -1;
  esp_http_client_set_header(client, "Accept", "application/json");
  if (cfg->token[0] != '\0') {
    esp_http_client_set_header(client, "Authorization", auth);
  }

  esp_err_t err = esp_http_client_perform(client);
  int status = (err == ESP_OK) ? esp_http_client_get_status_code(client) : -1;
  esp_http_client_cleanup(client);

  if (err != ESP_OK) {
    ESP_LOGW(TAG, "GET %s failed: %s", path, esp_err_to_name(err));
    return -1;
  }
  if (hb.overflow) {
    ESP_LOGW(TAG, "GET %s response overflowed %u bytes", path, (unsigned)out_cap);
    return -2;
  }
  return status;
}

static void sync_task(void *arg) {
  (void)arg;
  char *quota_tmp = heap_caps_malloc(TT_QUOTAS_JSON_MAX, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
  char *work_tmp = heap_caps_malloc(TT_WORK_JSON_MAX, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
  if (!quota_tmp || !work_tmp) {
    ESP_LOGE(TAG, "failed to allocate PSRAM HTTP buffers");
    vTaskDelete(NULL);
    return;
  }

  bool has_quota = false;
  bool was_online = false;
  TickType_t next_quota = xTaskGetTickCount();
  TickType_t next_work = next_quota;

  for (;;) {
    xSemaphoreTake(s_wake_sem, pdMS_TO_TICKS(500));

    if (!tt_net_is_online()) {
      was_online = false;
      xSemaphoreTake(s_sync_mu, portMAX_DELAY);
      copy_str(s_state, sizeof(s_state), has_quota ? "stale" : "offline");
      s_syncing = false;
      xSemaphoreGive(s_sync_mu);
      continue;
    }

    if (!was_online) {
      was_online = true;
      vTaskDelay(pdMS_TO_TICKS(350));
    }

    tt_config_t cfg;
    tt_cfg_get(&cfg);
    if (cfg.bridge_host[0] == '\0' || cfg.token[0] == '\0') {
      xSemaphoreTake(s_sync_mu, portMAX_DELAY);
      copy_str(s_state, sizeof(s_state), "config");
      s_syncing = false;
      xSemaphoreGive(s_sync_mu);
      continue;
    }

    TickType_t now = xTaskGetTickCount();
    bool do_quota = s_force_quota || ((int32_t)(now - next_quota) >= 0);
    bool do_work = ((int32_t)(now - next_work) >= 0);

    if (do_quota) {
      s_force_quota = false;
      xSemaphoreTake(s_sync_mu, portMAX_DELAY);
      s_syncing = true;
      xSemaphoreGive(s_sync_mu);

      int code = fetch_endpoint(&cfg, "/api/quotas", quota_tmp, TT_QUOTAS_JSON_MAX, 20000);
      xSemaphoreTake(s_sync_mu, portMAX_DELAY);
      if (code == 200 && quota_tmp[0] == '{') {
        copy_str(s_quotas_json, TT_QUOTAS_JSON_MAX, quota_tmp);
        s_quotas_rev++;
        has_quota = true;
        copy_str(s_state, sizeof(s_state), "live");
        next_quota = xTaskGetTickCount() + pdMS_TO_TICKS(QUOTA_INTERVAL_MS);
        ESP_LOGI(TAG, "quotas synced (%u bytes, rev=%u)",
                 (unsigned)strlen(quota_tmp), (unsigned)s_quotas_rev);
      } else if (code == 401 || code == 403) {
        copy_str(s_state, sizeof(s_state), "auth");
        next_quota = xTaskGetTickCount() + pdMS_TO_TICKS(QUOTA_RETRY_MS);
      } else {
        copy_str(s_state, sizeof(s_state), has_quota ? "stale" : "offline");
        next_quota = xTaskGetTickCount() + pdMS_TO_TICKS(QUOTA_RETRY_MS);
      }
      s_syncing = false;
      xSemaphoreGive(s_sync_mu);
    }

    if (do_work) {
      if (do_quota) {
        vTaskDelay(pdMS_TO_TICKS(150));
      }
      int code = fetch_endpoint(&cfg, "/api/work", work_tmp, TT_WORK_JSON_MAX, 5000);
      xSemaphoreTake(s_sync_mu, portMAX_DELAY);
      if (code == 200 && work_tmp[0] == '{') {
        if (strcmp(s_work_json, work_tmp) != 0) {
          copy_str(s_work_json, TT_WORK_JSON_MAX, work_tmp);
          s_work_rev++;
        }
      }
      xSemaphoreGive(s_sync_mu);
      next_work = xTaskGetTickCount() + pdMS_TO_TICKS(WORK_INTERVAL_MS);
    }
  }
}

void tt_sync_start(void) {
  if (!s_sync_mu) s_sync_mu = xSemaphoreCreateMutex();
  if (!s_wake_sem) s_wake_sem = xSemaphoreCreateBinary();
  if (!s_quotas_json) {
    s_quotas_json = heap_caps_calloc(1, TT_QUOTAS_JSON_MAX, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
  }
  if (!s_work_json) {
    s_work_json = heap_caps_calloc(1, TT_WORK_JSON_MAX, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
  }
  xTaskCreatePinnedToCore(sync_task, "tuantuan_sync", 8192, NULL, 2, NULL, 1);
}

void tt_sync_trigger_now(void) {
  s_force_quota = true;
  if (s_wake_sem) xSemaphoreGive(s_wake_sem);
}

void tt_sync_snapshot(char *state, uint32_t state_sz,
                      char *quotas_json, uint32_t quotas_sz,
                      uint32_t known_qrev,
                      uint32_t *quotas_rev,
                      char *work_json, uint32_t work_sz,
                      uint32_t known_wrev,
                      uint32_t *work_rev,
                      bool *syncing) {
  if (!s_sync_mu) return;
  xSemaphoreTake(s_sync_mu, portMAX_DELAY);
  copy_str(state, state_sz, s_state);
  if (quotas_json && s_quotas_json && s_quotas_rev != known_qrev) {
    copy_str(quotas_json, quotas_sz, s_quotas_json);
  }
  *quotas_rev = s_quotas_rev;
  if (work_json && s_work_json && s_work_rev != known_wrev) {
    copy_str(work_json, work_sz, s_work_json);
  }
  *work_rev = s_work_rev;
  *syncing = s_syncing;
  xSemaphoreGive(s_sync_mu);
}
