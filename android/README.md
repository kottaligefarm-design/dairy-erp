# Android app (build notes for the Kiro Web sandbox)

The sandbox mounts `/root` read-only and defaults to JDK 25, which this Gradle version cannot use. Every build therefore needs:

```
export JAVA_HOME=/root/.local/share/mise/installs/java/corretto-21.0.13.1.2   # JDK 21
export ANDROID_HOME=/projects/sandbox/.android-sdk                            # SDK 35, build-tools 35.0.0
export ANDROID_USER_HOME=/projects/sandbox/.android-user                      # debug keystore location
export GRADLE_USER_HOME=/projects/sandbox/.gradle-home                        # Gradle cache (HOME is read-only)
echo "sdk.dir=$ANDROID_HOME" > local.properties
./gradlew assembleDebug --no-daemon
```
Output: `app/build/outputs/apk/debug/app-debug.apk` (debug-signed, for testing only, not for the Play Store).

If `/projects/sandbox/.android-sdk` is missing in a new sandbox, install it with `sdkmanager "platform-tools" "platforms;android-35" "build-tools;35.0.0"` from the Android command-line tools.
