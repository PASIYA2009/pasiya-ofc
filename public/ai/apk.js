/* PASIYA AI - wrap the web files of a project in an Android WebView app.
   The download is a source ZIP; GitHub Actions compiles the APK from it. */
(function (root) {
  "use strict";
  var WORKFLOW = [
    "name: Build APK", "on: [push, workflow_dispatch]", "jobs:", "  build:", "    runs-on: ubuntu-latest", "    steps:",
    "      - uses: actions/checkout@v4",
    "      - uses: actions/setup-java@v4", "        with:", "          distribution: temurin", "          java-version: '17'",
    "      - uses: gradle/actions/setup-gradle@v4", "        with:", "          gradle-version: '8.7'",
    "      - run: gradle assembleDebug --no-daemon",
    "      - uses: actions/upload-artifact@v4", "        with:", "          name: app-apk", "          path: app/build/outputs/apk/debug/app-debug.apk", ""
  ].join("\n");
  var SETTINGS = 'pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }\ndependencyResolutionManagement { repositories { google(); mavenCentral() } }\nrootProject.name = "PasiyaApp"\ninclude ":app"\n';
  var TOP = 'plugins { id "com.android.application" version "8.5.2" apply false }\n';
  var APP = 'plugins { id "com.android.application" }\nandroid {\n  namespace "com.pasiya.app"\n  compileSdk 34\n  defaultConfig {\n    applicationId "com.pasiya.app"\n    minSdk 24\n    targetSdk 34\n    versionCode 1\n    versionName "1.0"\n  }\n}\n';
  var MANIFEST = '<?xml version="1.0" encoding="utf-8"?>\n<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n  <uses-permission android:name="android.permission.INTERNET" />\n  <application android:label="PASIYA App" android:theme="@android:style/Theme.DeviceDefault.NoActionBar">\n    <activity android:name=".MainActivity" android:exported="true" android:configChanges="orientation|screenSize|keyboardHidden">\n      <intent-filter>\n        <action android:name="android.intent.action.MAIN" />\n        <category android:name="android.intent.category.LAUNCHER" />\n      </intent-filter>\n    </activity>\n  </application>\n</manifest>\n';
  var JAVA = 'package com.pasiya.app;\n\nimport android.app.Activity;\nimport android.os.Bundle;\nimport android.webkit.WebChromeClient;\nimport android.webkit.WebView;\nimport android.webkit.WebViewClient;\n\npublic class MainActivity extends Activity {\n  private WebView web;\n\n  @Override\n  protected void onCreate(Bundle state) {\n    super.onCreate(state);\n    web = new WebView(this);\n    web.getSettings().setJavaScriptEnabled(true);\n    web.getSettings().setDomStorageEnabled(true);\n    web.getSettings().setAllowFileAccess(true);\n    web.setWebViewClient(new WebViewClient());\n    web.setWebChromeClient(new WebChromeClient());\n    setContentView(web);\n    web.loadUrl("file:///android_asset/www/index.html");\n  }\n\n  @Override\n  public void onBackPressed() {\n    if (web.canGoBack()) web.goBack(); else super.onBackPressed();\n  }\n}\n';
  var README = "APK eka hadaganne mehemai (computer ekak lesi):\n\n1. Me ZIP eka extract karanna.\n2. github.com eke aluth repository ekak hadanna.\n3. Extract karapu SIYALLA upload karanna (.github folder ekath ekka).\n   .github folder eka upload wune nathnam: Add file > Create new file, nama .github/workflows/build-apk.yml dala ethule thiyena dewal paste karanna.\n4. Repository eke Actions tab > Build APK > ivara wenakan inna.\n5. Yata thiyena 'app-apk' download karanna. Eke ethule app-debug.apk thiyenawa.\n\nMeka debug APK ekak (test karanna). Play Store ekata danna nam signed release build ekak oni.\n";

  function webRoot(files) {
    var html = Object.keys(files).filter(function (p) { return /\.html?$/i.test(p) && !/^attached\//.test(p); });
    html.sort(function (a, b) { return (/(^|\/)index\.html$/i.test(b) - /(^|\/)index\.html$/i.test(a)) || a.split("/").length - b.split("/").length; });
    return html[0] || "";
  }
  function build(files, bins) {
    var main = webRoot(files); if (!main) return null;
    var base = main.slice(0, main.lastIndexOf("/") + 1), out = [
      { path: ".github/workflows/build-apk.yml", content: WORKFLOW }, { path: "settings.gradle", content: SETTINGS },
      { path: "build.gradle", content: TOP }, { path: "app/build.gradle", content: APP },
      { path: "app/src/main/AndroidManifest.xml", content: MANIFEST },
      { path: "app/src/main/java/com/pasiya/app/MainActivity.java", content: JAVA }, { path: "README.txt", content: README }
    ];
    var all = Object.assign({}, bins || {}, files);
    Object.keys(all).forEach(function (p) {
      if (p.indexOf(base) !== 0 || /^attached\//.test(p)) return;
      var rel = p === main ? "index.html" : p.slice(base.length);
      out.push({ path: "app/src/main/assets/www/" + rel, content: all[p] });
    });
    return root.PZip.create(out);
  }
  root.PApk = { build: build, canBuild: function (files) { return !!webRoot(files); } };
})(typeof window !== "undefined" ? window : globalThis);
