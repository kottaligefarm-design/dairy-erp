# Source this before Android/Gradle commands: . /projects/sandbox/android-env.sh
# /root is read-only in this sandbox, so every tool cache is redirected to writable paths.
export JAVA_HOME=/root/.local/share/mise/installs/java/corretto-21.0.13.1.2
export ANDROID_HOME=/projects/sandbox/.android-sdk
export ANDROID_SDK_ROOT=$ANDROID_HOME
export ANDROID_USER_HOME=/projects/sandbox/.android-user
export GRADLE_USER_HOME=/projects/sandbox/.gradle-home
export PATH=$JAVA_HOME/bin:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH
mkdir -p "$ANDROID_USER_HOME" "$GRADLE_USER_HOME"
export GRADLE_BIN=/root/.local/share/mise/installs/gradle/8.14.9/gradle-8.14.9/bin/gradle
