/* SPDX-License-Identifier: MIT */
#pragma once

#include "pocket_app/app.h"
#include "pocket_app/bridge.h"

#ifdef __cplusplus
extern "C" {
#endif

void tuantuan_bridge_init(void);
void tuantuan_bridge_on_app_start(pocket_app *app);
void tuantuan_bridge_before_frame(void *context);
void tuantuan_bridge_on_request(void *context,
                                const pocket_app_request *request);

#ifdef __cplusplus
}
#endif
