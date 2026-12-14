import type { AndroidSourceFile } from './androidConfigFiles';
import { buildReleaseUrls, type AutoUpdateConfig } from '../engine/updateManager';

/**
 * Generates GitHub Actions CI/CD workflow + Android Kotlin in-app auto-updater
 * parameterized with the user's separate GitHub repository & unique Application ID.
 */
export function buildAndroidUpdateFiles(config: AutoUpdateConfig): AndroidSourceFile[] {
  const owner = config.githubOwner.trim() || 'your-github-username';
  const repo = config.githubRepo.trim() || 'jarvis-voice-assistant-android';
  const appId = config.applicationId.trim() || 'com.voiceassist.jarvis';
  const { versionJsonUrl } = buildReleaseUrls(owner, repo);

  return [
    {
      id: 'github-auto-release-workflow',
      path: '.github/workflows/android-auto-release.yml',
      group: 'Auto-Update & CI/CD',
      language: 'yaml',
      summary:
        'Builds APK automatically on every push to main or master using Gradle 8.9 (no gradlew required), computes SHA-256, writes version.json, and publishes a GitHub Release so installed phones auto-detect the update.',
      privilegeNote: 'User-Authorized',
      content: `name: Build & Auto-Release Jarvis Android APK

# IMPORTANT: Always host this project in its OWN separate GitHub repository
# (${owner}/${repo}) with unique applicationId (${appId})
# so it NEVER overwrites or triggers updates on any earlier project.

on:
  push:
    branches:
      - main
      - master
  workflow_dispatch:

permissions:
  contents: write

jobs:
  build_and_release:
    runs-on: ubuntu-latest

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '17'

      - name: Set up Gradle
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '8.9'

      - name: Cache debug signing keystore for seamless in-app updates
        uses: actions/cache@v4
        with:
          path: ~/.android/debug.keystore
          key: jarvis-android-debug-keystore-v1

      - name: Compute auto-incrementing version
        id: ver
        run: |
          VERSION_CODE=$((100 + \${{ github.run_number }}))
          VERSION_NAME="1.0.\${{ github.run_number }}"
          echo "code=$VERSION_CODE" >> "$GITHUB_OUTPUT"
          echo "name=$VERSION_NAME" >> "$GITHUB_OUTPUT"
          echo "tag=v$VERSION_NAME" >> "$GITHUB_OUTPUT"

      - name: Decode Release Keystore (if configured in GitHub Secrets)
        id: signing
        run: |
          if [ -n "\${{ secrets.KEYSTORE_BASE64 }}" ]; then
            echo "\${{ secrets.KEYSTORE_BASE64 }}" | base64 --decode > android-app/app/release-keystore.jks
            echo "signed=true" >> "$GITHUB_OUTPUT"
          else
            echo "signed=false" >> "$GITHUB_OUTPUT"
          fi

      - name: Build Android APK
        working-directory: android-app
        env:
          KEYSTORE_PASSWORD: \${{ secrets.KEYSTORE_PASSWORD }}
          KEY_ALIAS: \${{ secrets.KEY_ALIAS }}
          KEY_PASSWORD: \${{ secrets.KEY_PASSWORD }}
        run: |
          if [ "\${{ steps.signing.outputs.signed }}" = "true" ]; then
            gradle assembleRelease \\
              -PversionCode=\${{ steps.ver.outputs.code }} \\
              -PversionName=\${{ steps.ver.outputs.name }} \\
              -PgithubRepo=\${{ github.repository }} \\
              --no-daemon
            cp app/build/outputs/apk/release/app-release.apk ../app-built.apk
          else
            gradle assembleDebug \\
              -PversionCode=\${{ steps.ver.outputs.code }} \\
              -PversionName=\${{ steps.ver.outputs.name }} \\
              -PgithubRepo=\${{ github.repository }} \\
              --no-daemon
            cp app/build/outputs/apk/debug/app-debug.apk ../app-built.apk
          fi

      - name: Generate SHA-256 & version.json manifest
        run: |
          APK_NAME="jarvis-voice-assistant-\${{ steps.ver.outputs.tag }}.apk"
          mv app-built.apk "$APK_NAME"
          SHA256=$(sha256sum "$APK_NAME" | awk '{print $1}')
          COMMIT_MSG=$(git log -1 --pretty=%s | tr '\\\\"' " '" | tr '\\n\\r' '  ')
          cat <<EOF > version.json
          {
            "versionCode": \${{ steps.ver.outputs.code }},
            "versionName": "\${{ steps.ver.outputs.name }}",
            "tagName": "\${{ steps.ver.outputs.tag }}",
            "apkFileName": "$APK_NAME",
            "apkUrl": "https://github.com/\${{ github.repository }}/releases/latest/download/$APK_NAME",
            "sha256": "$SHA256",
            "changelog": "$COMMIT_MSG",
            "releaseNotes": "$COMMIT_MSG",
            "mandatory": false
          }
          EOF
          echo "apk_name=$APK_NAME" >> "$GITHUB_ENV"

      - name: Publish GitHub Release (APK + version.json)
        uses: softprops/action-gh-release@v2
        with:
          tag_name: \${{ steps.ver.outputs.tag }}
          name: "Jarvis Voice Assistant \${{ steps.ver.outputs.tag }}"
          body: |
            Automated build from commit \`\${{ github.sha }}\`.
            Installed apps automatically check \`version.json\` and prompt the user to install this update in-app.
          files: |
            \${{ env.apk_name }}
            version.json
`,
    },
    {
      id: 'app-update-manager',
      path: 'app/src/main/java/com/voiceassist/app/update/AppUpdateManager.kt',
      group: 'Auto-Update & CI/CD',
      language: 'kotlin',
      summary:
        'Checks GitHub Releases version.json on launch, shows in-app update dialog, downloads APK with progress, verifies SHA-256 integrity, and installs via FileProvider.',
      privilegeNote: 'User-Authorized',
      content: `package com.voiceassist.app.update

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import androidx.core.content.FileProvider
import com.voiceassist.app.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

data class RemoteReleaseInfo(
    val versionCode: Int,
    val versionName: String,
    val apkFileName: String,
    val apkUrl: String,
    val sha256: String,
    val changelog: String
)

/**
 * Checks GitHub Releases for a newer APK build, verifies its SHA-256 digest,
 * and launches the Android PackageInstaller right from inside the app.
 */
class AppUpdateManager(private val activity: Activity) {

    companion object {
        // Points strictly to THIS project's own GitHub repository releases
        const val VERSION_JSON_URL = "${versionJsonUrl}"
        const val EXPECTED_HOST = "github.com"
        const val ALLOWED_RELEASE_HOST = "objects.githubusercontent.com"
    }

    suspend fun checkForUpdate(): RemoteReleaseInfo? = withContext(Dispatchers.IO) {
        val conn = (URL(VERSION_JSON_URL).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 10_000
            readTimeout = 10_000
            instanceFollowRedirects = true
        }
        try {
            if (conn.responseCode !in 200..299) return@withContext null
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            val json = JSONObject(body)
            val remoteCode = json.getInt("versionCode")
            if (remoteCode <= BuildConfig.VERSION_CODE) return@withContext null

            val apkUrl = json.getString("apkUrl")
            if (!apkUrl.startsWith("https://")) return@withContext null

            RemoteReleaseInfo(
                versionCode = remoteCode,
                versionName = json.getString("versionName"),
                apkFileName = json.optString("apkFileName", "jarvis-update.apk"),
                apkUrl = apkUrl,
                sha256 = json.optString("sha256", ""),
                changelog = json.optString("changelog", "New improvements and fixes.")
            )
        } finally {
            conn.disconnect()
        }
    }

    fun showUpdateDialog(
        release: RemoteReleaseInfo,
        onConfirmDownload: (RemoteReleaseInfo) -> Unit
    ) {
        AlertDialog.Builder(activity)
            .setTitle("New Version v\${release.versionName} Available")
            .setMessage(
                "Current: v\${BuildConfig.VERSION_NAME}\\n" +
                    "New Build: v\${release.versionName} (Code \${release.versionCode})\\n\\n" +
                    "What's New:\\n\${release.changelog}"
            )
            .setPositiveButton("Update & Install") { _, _ -> onConfirmDownload(release) }
            .setNegativeButton("Later", null)
            .show()
    }

    suspend fun downloadVerifyAndInstall(
        release: RemoteReleaseInfo,
        onProgress: (Int) -> Unit
    ): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            val dir = activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
                ?: throw IllegalStateException("Downloads directory unavailable")
            val apkFile = File(dir, release.apkFileName)

            val conn = (URL(release.apkUrl).openConnection() as HttpURLConnection).apply {
                connectTimeout = 15_000
                readTimeout = 30_000
                instanceFollowRedirects = true
            }
            val totalBytes = conn.contentLengthLong.coerceAtLeast(1L)
            val digest = MessageDigest.getInstance("SHA-256")

            conn.inputStream.use { input ->
                FileOutputStream(apkFile).use { output ->
                    val buffer = ByteArray(8192)
                    var downloaded = 0L
                    while (true) {
                        val read = input.read(buffer)
                        if (read == -1) break
                        output.write(buffer, 0, read)
                        digest.update(buffer, 0, read)
                        downloaded += read
                        onProgress(((downloaded * 100) / totalBytes).toInt().coerceIn(0, 100))
                    }
                }
            }

            // Security check: verify SHA-256 matches GitHub Release version.json
            if (release.sha256.isNotBlank()) {
                val computed = digest.digest().joinToString("") { "%02x".format(it) }
                if (!computed.equals(release.sha256, ignoreCase = true)) {
                    apkFile.delete()
                    throw SecurityException("APK SHA-256 verification failed. Update aborted.")
                }
            }

            withContext(Dispatchers.Main) {
                triggerPackageInstaller(apkFile)
            }
        }
    }

    private fun triggerPackageInstaller(apkFile: File) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !activity.packageManager.canRequestPackageInstalls()
        ) {
            val permIntent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:\${activity.packageName}")
            )
            activity.startActivity(permIntent)
            return
        }

        val apkUri = FileProvider.getUriForFile(
            activity,
            "\${activity.packageName}.fileprovider",
            apkFile
        )
        val installIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(apkUri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        activity.startActivity(installIntent)
    }
}
`,
    },
    {
      id: 'file-provider-paths-xml',
      path: 'app/src/main/res/xml/file_provider_paths.xml',
      group: 'Auto-Update & CI/CD',
      language: 'xml',
      summary:
        'Exposes only the app-private Download/ folder to Android PackageInstaller via FileProvider for secure in-app APK installation.',
      privilegeNote: 'User-Authorized',
      content: `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <!-- Scoped strictly to app-private downloaded update APKs -->
    <external-files-path
        name="apk_updates"
        path="Download/" />
</paths>`,
    },
  ];
}
