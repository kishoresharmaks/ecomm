/* eslint-disable @typescript-eslint/no-require-imports */
/* global module, process, require */

const fs = require("node:fs");
const path = require("node:path");
const {
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withGradleProperties,
} = require("expo/config-plugins");

const sentryOrganization = process.env.SENTRY_ORG ?? process.env.EXPO_PUBLIC_SENTRY_ORG;
const sentryProject = process.env.SENTRY_PROJECT ?? process.env.EXPO_PUBLIC_SENTRY_PROJECT;
const easProjectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID ?? "e77779de-aa9a-447c-a0eb-91802cf2deb0";
const androidGoogleServicesFile =
  process.env.GOOGLE_SERVICES_JSON ??
  (fs.existsSync("./google-services.json")
    ? "./google-services.json"
    : fs.existsSync("./android/app/google-services.json")
      ? "./android/app/google-services.json"
      : undefined);
const sentryPlugin =
  sentryOrganization && sentryProject
    ? [
        [
          "@sentry/react-native/expo",
          {
            organization: sentryOrganization,
            project: sentryProject,
            url: "https://sentry.io/",
          },
        ],
      ]
    : [];

const DELIVERY_PROGUARD_MARKER = "# 1HandIndia Delivery R8 Keep Rules";
const DELIVERY_PROGUARD_RULES = `${DELIVERY_PROGUARD_MARKER}
-keep class com.facebook.react.** { *; }
-keep class com.facebook.hermes.** { *; }
-dontwarn com.facebook.react.**
-dontwarn com.facebook.hermes.**
-dontwarn com.facebook.react.modules.network.**

-keep class com.swmansion.reanimated.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }
-keep class com.shopify.flashlist.** { *; }
-dontwarn com.shopify.flashlist.**
-keep class com.swmansion.rnscreens.** { *; }
-dontwarn com.swmansion.rnscreens.**
-keep class com.horcrux.svg.** { *; }
-keep class com.facebook.react.views.image.** { *; }
-dontwarn com.horcrux.svg.**

-keep class expo.modules.** { *; }
-keep class expo.modules.kotlin.** { *; }
-dontwarn expo.modules.**
-keep class expo.modules.notifications.** { *; }
-dontwarn expo.modules.notifications.**
-keep class expo.modules.location.** { *; }
-dontwarn expo.modules.location.**
-keep class expo.modules.securestore.** { *; }
-dontwarn expo.modules.securestore.**
-keep class expo.modules.filesystem.** { *; }
-dontwarn expo.modules.filesystem.**
-keep class expo.modules.imagepicker.** { *; }
-dontwarn expo.modules.imagepicker.**
-keep class expo.modules.webbrowser.** { *; }
-dontwarn expo.modules.webbrowser.**
-keep class expo.modules.sharing.** { *; }
-dontwarn expo.modules.sharing.**
-keep class expo.modules.devclient.** { *; }
-keep class expo.modules.devlauncher.** { *; }
-dontwarn expo.modules.devclient.**
-dontwarn expo.modules.devlauncher.**

-keep class com.google.firebase.** { *; }
-keep class com.google.android.gms.** { *; }
-dontwarn com.google.firebase.**
-dontwarn com.google.android.gms.**

-keep class io.sentry.** { *; }
-dontwarn io.sentry.**
-dontwarn okhttp3.**
-dontwarn okio.**

-keepattributes Signature
-keepattributes InnerClasses
-keepattributes EnclosingMethod
-keepattributes *Annotation*
-keepclassmembers class * {
    @com.facebook.react.uimanager.annotations.ReactProp <methods>;
}
-keepclassmembers class * {
    @com.facebook.react.uimanager.annotations.ReactPropGroup <methods>;
}
-keepclassmembers class * implements com.facebook.react.touch.BasedReactEvent {
    public *;
}
`;

function setGradleProperty(properties, key, value) {
  const existing = properties.find((item) => item.key === key);
  if (existing) {
    existing.value = value;
  } else {
    properties.push({ type: "property", key, value });
  }
}

function withAndroidPlayStoreCompliance(config) {
  config = withAndroidManifest(config, (modConfig) => {
    const mainActivity = modConfig.modResults.manifest.application?.[0]?.activity?.find(
      (activity) => activity.$?.["android:name"] === ".MainActivity",
    );
    if (mainActivity) {
      mainActivity.$["android:resizeableActivity"] = "true";
    }
    return modConfig;
  });

  config = withGradleProperties(config, (modConfig) => {
    setGradleProperty(modConfig.modResults, "android.enableMinifyInReleaseBuilds", "true");
    setGradleProperty(modConfig.modResults, "android.enableShrinkResourcesInReleaseBuilds", "true");
    setGradleProperty(modConfig.modResults, "android.enableResourceOptimizations", "true");
    setGradleProperty(modConfig.modResults, "android.enablePngCrunchInReleaseBuilds", "true");
    return modConfig;
  });

  config = withAppBuildGradle(config, (modConfig) => {
    let contents = modConfig.modResults.contents;
    contents = contents.replace(
      /def enableMinifyInReleaseBuilds\s*=.*$/m,
      "def enableMinifyInReleaseBuilds = true",
    );
    contents = contents.replace(
      /def enableShrinkResourcesInReleaseBuilds\s*=.*$/m,
      "def enableShrinkResourcesInReleaseBuilds = true",
    );
    contents = contents.replace(/minifyEnabled\s+enableMinifyInReleaseBuilds/, "minifyEnabled true");
    contents = contents.replace(/shrinkResources\s+.*$/m, "shrinkResources true");
    if (!/minifyEnabled\s+true/.test(contents)) {
      contents = contents.replace(
        /(release\s*\{[\s\S]*?)(proguardFiles\s)/,
        "$1minifyEnabled true\n            shrinkResources true\n            $2",
      );
    }
    modConfig.modResults.contents = contents;
    return modConfig;
  });

  config = withDangerousMod(config, [
    "android",
    (modConfig) => {
      const proguardPath = path.join(modConfig.modRequest.platformProjectRoot, "app", "proguard-rules.pro");
      const current = fs.existsSync(proguardPath) ? fs.readFileSync(proguardPath, "utf8") : "";
      if (!current.includes(DELIVERY_PROGUARD_MARKER)) {
        const next = current.trimEnd() ? `${current.trimEnd()}\n\n${DELIVERY_PROGUARD_RULES}` : DELIVERY_PROGUARD_RULES;
        fs.writeFileSync(proguardPath, next, "utf8");
      }
      return modConfig;
    },
  ]);

  return config;
}

module.exports = {
  expo: {
    owner: "onehandindiasteam",
    name: "1HandIndia Delivery",
    slug: "onehandindia-delivery",
    scheme: "onehandindia-delivery",
    version: "1.0.0",
    privacyPolicy: "https://1handindia.com/privacy-policy",
    orientation: "portrait",
    userInterfaceStyle: "light",
    icon: "./assets/icon.png",
    backgroundColor: "#FFFCFB",
    primaryColor: "#ED3500",
    splash: {
      image: "./assets/splash-logo.png",
      resizeMode: "contain",
      backgroundColor: "#FFFCFB",
    },
    android: {
      package: "com.onehandindia.delivery",
      allowBackup: false,
      ...(androidGoogleServicesFile ? { googleServicesFile: androidGoogleServicesFile } : {}),
      adaptiveIcon: {
        foregroundImage: "./assets/adaptive-icon.png",
        backgroundColor: "#FFFCFB",
      },
      permissions: [
        "android.permission.ACCESS_COARSE_LOCATION",
        "android.permission.ACCESS_FINE_LOCATION",
        "android.permission.POST_NOTIFICATIONS",
        "android.permission.CAMERA",
      ],
      blockedPermissions: [
        "android.permission.ACCESS_BACKGROUND_LOCATION",
        "android.permission.FOREGROUND_SERVICE_LOCATION",
        "android.permission.RECORD_AUDIO",
      ],
    },
    ios: {
      bundleIdentifier: "com.onehandindia.delivery",
      buildNumber: "1",
      supportsTablet: false,
      infoPlist: {
        ITSAppUsesNonExemptEncryption: false,
        NSUserNotificationsUsageDescription:
          "Allow 1HandIndia Delivery to send assigned-order, return pickup, COD, and route alerts.",
        UIBackgroundModes: ["remote-notification"],
      },
    },
    plugins: [
      "expo-router",
      "expo-secure-store",
      "expo-web-browser",
      [
        "expo-notifications",
        {
          icon: "./assets/notification-icon.png",
          color: "#ED3500",
          defaultChannel: "delivery-alerts",
        },
      ],
      [
        "expo-location",
        {
          locationWhenInUsePermission:
            "Allow 1HandIndia Delivery to use your location while managing assigned deliveries.",
          isAndroidBackgroundLocationEnabled: false,
          isIosBackgroundLocationEnabled: false,
        },
      ],
      [
        "expo-image-picker",
        {
          photosPermission: "Allow 1HandIndia Delivery to choose delivery proof images.",
          cameraPermission: "Allow 1HandIndia Delivery to capture delivery proof photos.",
          microphonePermission: false,
        },
      ],
      [
        "expo-splash-screen",
        {
          image: "./assets/splash-logo.png",
          imageWidth: 280,
          resizeMode: "contain",
          backgroundColor: "#FFFCFB",
        },
      ],
      "expo-sharing",
      withAndroidPlayStoreCompliance,
      ...sentryPlugin,
    ],
    experiments: {
      typedRoutes: true,
    },
    extra: {
      ...(easProjectId ? { eas: { projectId: easProjectId } } : {}),
    },
  },
};
