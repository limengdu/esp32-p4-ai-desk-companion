/* SPDX-License-Identifier: MIT */
#include "bridge_internal.h"

#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "m5_corep4x/audio.h"
#include "m5_corep4x/bsp.h"
#include <stdint.h>
#include <string.h>

static const char *TAG = "tt_audio";

extern const uint8_t waiting_wav_start[] asm("_binary_waiting_wav_start");
extern const uint8_t waiting_wav_end[] asm("_binary_waiting_wav_end");
extern const uint8_t failed_wav_start[] asm("_binary_failed_wav_start");
extern const uint8_t failed_wav_end[] asm("_binary_failed_wav_end");
extern const uint8_t finished_wav_start[] asm("_binary_finished_wav_start");
extern const uint8_t finished_wav_end[] asm("_binary_finished_wav_end");

static QueueHandle_t s_queue = NULL;
static volatile int8_t s_volume = 80;
static volatile bool s_started = false;

static bool find_wav_pcm(const uint8_t *buf, size_t len,
                         const uint8_t **pcm_out, size_t *bytes_out) {
  if (!buf || len < 44) return false;
  if (memcmp(buf, "RIFF", 4) != 0 || memcmp(buf + 8, "WAVE", 4) != 0) {
    return false;
  }
  size_t off = 12;
  while (off + 8 <= len) {
    uint32_t chunk_sz = (uint32_t)buf[off + 4] |
                        ((uint32_t)buf[off + 5] << 8) |
                        ((uint32_t)buf[off + 6] << 16) |
                        ((uint32_t)buf[off + 7] << 24);
    if (memcmp(buf + off, "data", 4) == 0) {
      size_t start = off + 8;
      if (start + chunk_sz > len) return false;
      *pcm_out = buf + start;
      *bytes_out = chunk_sz & ~(size_t)1u;
      return true;
    }
    off += 8 + (size_t)chunk_sz + (chunk_sz & 1u);
  }
  return false;
}

static bool lookup_chime(tt_chime_t kind, const uint8_t **pcm, size_t *bytes) {
  switch (kind) {
    case TT_CHIME_WAITING:
      return find_wav_pcm(waiting_wav_start,
                          (size_t)(waiting_wav_end - waiting_wav_start),
                          pcm, bytes);
    case TT_CHIME_FAILED:
      return find_wav_pcm(failed_wav_start,
                          (size_t)(failed_wav_end - failed_wav_start),
                          pcm, bytes);
    case TT_CHIME_FINISHED:
      return find_wav_pcm(finished_wav_start,
                          (size_t)(finished_wav_end - finished_wav_start),
                          pcm, bytes);
    default:
      return false;
  }
}

static bool ensure_audio_init(int vol) {
  if (m5_corep4x_audio_ready()) return true;
  if (m5_corep4x_set_switch(M5_COREP4X_SWITCH_AUDIO, true) != ESP_OK) {
    ESP_LOGW(TAG, "failed to enable audio codec rail");
    return false;
  }
  vTaskDelay(pdMS_TO_TICKS(20));
  esp_err_t err = m5_corep4x_audio_init(vol);
  if (err != ESP_OK) {
    ESP_LOGW(TAG, "audio init failed: %s", esp_err_to_name(err));
    return false;
  }
  ESP_LOGI(TAG, "audio codec initialized (vol=%d)", vol);
  return true;
}

static void play_pcm_now(const uint8_t *pcm, size_t byte_len, int vol) {
  if (!pcm || byte_len < 2 || vol <= 0) return;
  if (!ensure_audio_init(vol)) return;

  m5_corep4x_audio_set_volume(vol);
  m5_corep4x_set_switch(M5_COREP4X_SWITCH_SPEAKER, true);
  vTaskDelay(pdMS_TO_TICKS(15));

  /* Convert 16-bit mono PCM into stereo 32-bit I2S frames (ES8311 plays left slot). */
  int32_t frames[256 * 2];
  size_t total_samples = byte_len / 2;
  size_t pos = 0;
  while (pos < total_samples) {
    size_t chunk = total_samples - pos;
    if (chunk > 256) chunk = 256;
    for (size_t i = 0; i < chunk; i++) {
      const uint8_t *p = pcm + (pos + i) * 2;
      int16_t s = (int16_t)((uint16_t)p[0] | ((uint16_t)p[1] << 8));
      int32_t v = ((int32_t)s) << 16;
      frames[i * 2] = v;
      frames[i * 2 + 1] = v;
    }
    m5_corep4x_audio_write(frames, chunk * M5_COREP4X_AUDIO_FRAME_BYTES);
    pos += chunk;
  }

  /* Flush DMA ring with 40 ms silence before powering down the amp. */
  memset(frames, 0, sizeof(frames));
  for (int i = 0; i < 3; i++) {
    m5_corep4x_audio_write(frames, sizeof(frames));
  }
  m5_corep4x_set_switch(M5_COREP4X_SWITCH_SPEAKER, false);
}

static void audio_task(void *arg) {
  (void)arg;
  uint8_t id = 0;
  for (;;) {
    if (xQueueReceive(s_queue, &id, portMAX_DELAY) != pdTRUE) continue;
    int8_t vol = s_volume;
    if (vol <= 0) continue;
    const uint8_t *pcm = NULL;
    size_t bytes = 0;
    if (!lookup_chime((tt_chime_t)id, &pcm, &bytes)) {
      ESP_LOGW(TAG, "chime %u WAV parse failed", (unsigned)id);
      continue;
    }
    play_pcm_now(pcm, bytes, (int)vol);
  }
}

void tt_audio_start(void) {
  if (s_started) return;
  tt_config_t cfg;
  tt_cfg_get(&cfg);
  s_volume = cfg.volume;
  s_queue = xQueueCreate(4, sizeof(uint8_t));
  if (!s_queue) {
    ESP_LOGE(TAG, "failed to create chime queue");
    return;
  }
  if (xTaskCreatePinnedToCore(audio_task, "tt_audio", 4096, NULL, 4, NULL, 1) != pdPASS) {
    ESP_LOGE(TAG, "failed to spawn audio task");
    return;
  }
  s_started = true;
  ESP_LOGI(TAG, "audio service started (vol=%d)", (int)s_volume);
}

void tt_audio_set_volume(int8_t signed_vol, bool persist, bool preview) {
  if (signed_vol < -100) signed_vol = -100;
  if (signed_vol > 100) signed_vol = 100;
  s_volume = signed_vol;
  if (persist) {
    tt_cfg_set_volume(signed_vol);
  }
  if (signed_vol > 0 && m5_corep4x_audio_ready()) {
    m5_corep4x_audio_set_volume((int)signed_vol);
  }
  if (preview && signed_vol > 0 && s_queue) {
    uint8_t id = (uint8_t)TT_CHIME_FINISHED;
    if (xQueueSend(s_queue, &id, 0) != pdTRUE) {
      uint8_t drop = 0;
      xQueueReceive(s_queue, &drop, 0);
      xQueueSend(s_queue, &id, 0);
    }
  }
}

void tt_audio_play(tt_chime_t kind) {
  if (!s_queue || s_volume <= 0) return;
  uint8_t id = (uint8_t)kind;
  xQueueSend(s_queue, &id, 0);
}
