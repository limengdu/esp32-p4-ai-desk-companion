/* SPDX-License-Identifier: MIT */
#pragma once

#include "pocket_app/app.h"

#ifdef __cplusplus
extern "C" {
#endif

void d1001_bridge_init(void);
void d1001_bridge_on_app_start(pocket_app *app);
void d1001_bridge_before_frame(void *context);
void d1001_bridge_on_request(void *context, const pocket_app_request *request);

#ifdef __cplusplus
}
#endif
