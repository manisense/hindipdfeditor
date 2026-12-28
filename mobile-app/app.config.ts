import type { ExpoConfig } from 'expo/config';
import { withGradleProperties, type ConfigPlugin } from 'expo/config-plugins';

/**
 * Gives Gradle a 6 GB heap. With the template's 2 GB, R8 (minifyReleaseWithR8) ran out of memory
 * on the release build and Gradle hung instead of failing. Seen in CI on 1.0.1; 6 GB built it in
 * about ten minutes.
 */
const withGradleHeap: ConfigPlugin = (config) =>
  withGradleProperties(config, (cfg) => {
    const key = 'org.gradle.jvmargs';
    cfg.modResults = cfg.modResults.filter(
      (item) => !(item.type === 'property' && item.key === key),
    );
    cfg.modResults.push({ type: 'property', key, value: '-Xmx6g -XX:MaxMetaspaceSize=1g' });
    return cfg;
  });

/**
 * Single source of truth for Expo / EAS / Play Store metadata. EAS Build runs `expo prebuild`
 * from this file on every production build — do not duplicate version codes in Gradle by hand.
 */
const config: ExpoConfig = {
  name: 'Hindi PDF Editor',
  slug: 'hindipdfeditor',
  owner: 'hindipdf',
  version: '1.2.0',
  // No manifest lock: tablets and foldables rotate (Play's large-screen guidance, and Android 16
  // ignores the lock there anyway). Phones stay portrait via src/hooks/useOrientationPolicy.ts.
  orientation: 'default',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  scheme: 'hindipdfeditor',
  android: {
    package: 'com.hindipdfeditor.app',
    versionCode: 9,
    allowBackup: false,
    adaptiveIcon: {
      backgroundColor: '#1843DD',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    // MANAGE_EXTERNAL_STORAGE backs the Files tab's list of the phone's PDFs and is asked for only
    // on "Allow access". It needs Google Play's all-files-access declaration (docs/PLAY_STORE.md).
    // Opening one PDF uses the system picker and needs no permission.
    permissions: [
      'INTERNET',
      'READ_EXTERNAL_STORAGE',
      'WRITE_EXTERNAL_STORAGE',
      'MANAGE_EXTERNAL_STORAGE',
    ],
    blockedPermissions: [
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.VIBRATE',
      'android.permission.RECORD_AUDIO',
      'android.permission.CAMERA',
    ],
    // Lists the app under "Open with" for PDFs in WhatsApp, Gmail and file managers. "Share" comes
    // from the expo-sharing plugin below; src/lib/incomingPdf.ts receives both.
    intentFilters: [
      {
        action: 'VIEW',
        category: ['DEFAULT', 'BROWSABLE'],
        data: [{ scheme: 'content', mimeType: 'application/pdf' }],
      },
    ],
    playStoreUrl: 'https://play.google.com/store/apps/details?id=com.hindipdfeditor.app',
  },
  runtimeVersion: {
    policy: 'appVersion',
  },
  updates: {
    url: 'https://u.expo.dev/4dfa75b3-300a-4f72-bdf5-2def8f613298',
  },
  plugins: [
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        imageWidth: 200,
        resizeMode: 'contain',
        backgroundColor: '#1843DD',
      },
    ],
    'expo-status-bar',
    'expo-system-ui',
    'expo-asset',
    ['expo-sharing', { android: { enabled: true, singleShareMimeTypes: ['application/pdf'] } }],
    'expo-font',
    'expo-updates',
    [
      'expo-build-properties',
      {
        android: {
          minSdkVersion: 24,
          enableMinifyInReleaseBuilds: true,
          enableShrinkResourcesInReleaseBuilds: true,
          extraProguardRules: [
            '-keep class com.google.mlkit.** { *; }',
            '-keep class com.google.android.gms.** { *; }',
            '-keep class expo.modules.** { *; }',
            '-keep class com.facebook.react.turbomodule.** { *; }',
          ].join('\n'),
        },
      },
    ],
  ],
  extra: {
    eas: {
      projectId: '4dfa75b3-300a-4f72-bdf5-2def8f613298',
    },
    privacyPolicyUrl: 'https://hindipdfeditor.com/privacy/',
  },
};

export default withGradleHeap(config);
