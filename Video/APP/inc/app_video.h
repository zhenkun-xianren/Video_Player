#ifndef APP_VIDEO_H
#define APP_VIDEO_H

#include "video_devices.h"

bool AppVideo_Start(const VideoDevices *devices);
bool AppVideo_Poll(const VideoDevices *devices);

#endif
