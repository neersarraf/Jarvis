import { ANDROID_CONFIG_FILES, type AndroidSourceFile } from './androidConfigFiles';
import { ANDROID_VOICE_SERVICE_FILES } from './androidVoiceServiceFiles';
import { ANDROID_VOICE_PROFILE_FILES } from './androidVoiceProfileFiles';
import { ANDROID_ACTION_FILES } from './androidActionFiles';
import { ANDROID_NOTIFICATION_FILES } from './androidNotificationFiles';
import { ANDROID_POWER_SUITE_FILES } from './androidPowerSuiteFiles';
import { buildAndroidUpdateFiles } from './androidUpdateFiles';
import { DEFAULT_UPDATE_CONFIG, type AutoUpdateConfig } from '../engine/updateManager';

export type { AndroidSourceFile };

export function buildAndroidProjectFiles(
  updateConfig: AutoUpdateConfig = DEFAULT_UPDATE_CONFIG
): AndroidSourceFile[] {
  const customAppId = updateConfig.applicationId.trim() || DEFAULT_UPDATE_CONFIG.applicationId;
  const configFiles = ANDROID_CONFIG_FILES.map((file) => {
    if (file.id === 'gradle') {
      return {
        ...file,
        content: file.content.replace(
          /applicationId = "[^"]+"/,
          `applicationId = "${customAppId}"`
        ),
      };
    }
    return file;
  });

  return [
    ...configFiles,
    ...ANDROID_VOICE_SERVICE_FILES,
    ...ANDROID_VOICE_PROFILE_FILES,
    ...ANDROID_ACTION_FILES,
    ...ANDROID_NOTIFICATION_FILES,
    ...ANDROID_POWER_SUITE_FILES,
    ...buildAndroidUpdateFiles(updateConfig),
  ];
}

export const ANDROID_PROJECT_FILES: AndroidSourceFile[] =
  buildAndroidProjectFiles(DEFAULT_UPDATE_CONFIG);
