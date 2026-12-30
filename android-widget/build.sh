#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
TARGET="${1:-prod}"
VERSION="${VERSION:-1}"
SDK="${ANDROID_HOME:-$HOME/Android/Sdk}"
export JAVA_HOME="${ANDROID_JDK:-$HOME/Android/jdk}"
PATH="$JAVA_HOME/bin:$SDK/build-tools/36.1.0:$PATH"
PLATFORM="$SDK/platforms/android-36/android.jar"
KEYS="$HOME/Android/keys"
case "$TARGET" in
  prod) API=https://rare-newt-735.convex.site; WEB=https://tucano.mmlo.app ;;
  dev) API=https://modest-eagle-555.convex.site; WEB=http://127.0.0.1:3000 ;;
  *) echo "uso: build.sh [prod|dev]" >&2; exit 1 ;;
esac
if [ ! -f "$KEYS/tucano-widget.jks" ]; then
  (umask 077; mkdir -p "$KEYS"; openssl rand -hex 24 > "$KEYS/tucano-widget.pass"
  keytool -genkeypair -keystore "$KEYS/tucano-widget.jks" -storepass:file "$KEYS/tucano-widget.pass" \
    -alias tucano -keyalg RSA -keysize 3072 -validity 20000 -dname "CN=Tucano Widget")
fi
rm -rf build; mkdir -p build/gen/app/mmlo/tucano/widget build/classes
cat > build/gen/app/mmlo/tucano/widget/Config.java <<JAVA
package app.mmlo.tucano.widget;
final class Config { static final String API = "$API"; static final String WEB = "$WEB"; }
JAVA
aapt2 compile --dir res -o build/res.zip
aapt2 link -I "$PLATFORM" --manifest AndroidManifest.xml --java build/gen \
  --min-sdk-version 26 --target-sdk-version 36 --version-code "$VERSION" --version-name "1.$VERSION" \
  -o build/base.apk build/res.zip
find src build/gen -name '*.java' > build/sources
javac -nowarn --release 17 -classpath "$PLATFORM" -d build/classes @build/sources
find build/classes -name '*.class' -print0 | xargs -0 d8 --release --min-api 26 --lib "$PLATFORM" --output build
(cd build && zip -q base.apk classes.dex)
zipalign -f 4 build/base.apk build/aligned.apk
apksigner sign --ks "$KEYS/tucano-widget.jks" --ks-pass "file:$KEYS/tucano-widget.pass" \
  --out "build/tucano-widget-$TARGET.apk" build/aligned.apk
apksigner verify "build/tucano-widget-$TARGET.apk"
ls -l "build/tucano-widget-$TARGET.apk"
