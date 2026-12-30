#!/bin/sh
# Run in gradle:8.11.1-jdk17, with the repository mounted at /work.
set -eu
export ANDROID_HOME=/work/.android-build/sdk
export GRADLE_USER_HOME=/work/.android-build/gradle
export PATH="$ANDROID_HOME/cmdline-tools/19.0/bin:$PATH"
if [ ! -f "$ANDROID_HOME/platforms/android-35/android.jar" ]; then
  yes | sdkmanager --licenses >/work/.android-build/sdk-licenses.log
  sdkmanager 'platforms;android-35' 'build-tools;35.0.0' 'platform-tools'
fi
# Reuse a signing identity across candidate builds. Never commit this key.
mkdir -p /work/.android-build/signing
if [ ! -f /work/.android-build/signing/candidate.keystore ]; then
  keytool -genkeypair -keystore /work/.android-build/signing/candidate.keystore -storepass android -keypass android -alias lism-candidate -dname 'CN=LisM Local Candidate' -keyalg RSA -keysize 3072 -validity 10000 >/dev/null 2>&1
fi
rm -rf android/app/src/main/assets
mkdir -p android/app/src/main/assets
cp -R dist/. android/app/src/main/assets/
gradle -p android --no-daemon ${GRADLE_OFFLINE:-} assembleRelease
