package com.voiceassist.jarvis.update

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.content.FileProvider
import com.voiceassist.jarvis.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

data class ReleaseManifest(
    val versionCode: Int,
    val versionName: String,
    val apkUrl: String,
    val sha256: String,
    val releaseNotes: String,
    val publishedAt: String
)

sealed class UpdateCheckResult {
    data class UpdateAvailable(val manifest: ReleaseManifest) : UpdateCheckResult()
    data class UpToDate(val currentVersionName: String, val currentVersionCode: Int) : UpdateCheckResult()
    data class Error(val message: String) : UpdateCheckResult()
}

class AppUpdateManager(private val context: Context) {

    fun githubRepo(): String = BuildConfig.GITHUB_REPO.trim()

    fun manifestUrl(): String {
        val repo = githubRepo()
        return "https://github.com/$repo/releases/latest/download/version.json"
    }

    suspend fun checkForUpdate(): UpdateCheckResult = withContext(Dispatchers.IO) {
        val repo = githubRepo()
        if (repo.isBlank() || repo.contains("your-github-username")) {
            return@withContext UpdateCheckResult.Error(
                "GitHub repo not configured yet. Push to GitHub Actions to embed your repo automatically."
            )
        }

        val urlString = manifestUrl()
        val connection = (URL(urlString).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            instanceFollowRedirects = true
            connectTimeout = 15_000
            readTimeout = 15_000
            setRequestProperty("Accept", "application/json")
        }

        try {
            val code = connection.responseCode
            if (code !in 200..299) {
                return@withContext UpdateCheckResult.Error("GitHub Releases returned HTTP $code")
            }
            val rawJson = connection.inputStream.bufferedReader().use { it.readText() }
            val json = JSONObject(rawJson)
            val remoteCode = json.getInt("versionCode")
            val remoteName = json.optString("versionName", "1.0.$remoteCode")
            val apkUrl = json.getString("apkUrl").trim()
            val sha256 = json.optString("sha256", "").trim().lowercase()
            val notes = json.optString("changelog").ifBlank {
                json.optString("releaseNotes", "New build available from GitHub.")
            }
            val publishedAt = json.optString("publishedAt", "")

            if (!apkUrl.startsWith("https://")) {
                return@withContext UpdateCheckResult.Error("Blocked insecure APK URL (HTTPS required).")
            }

            if (remoteCode > BuildConfig.VERSION_CODE) {
                UpdateCheckResult.UpdateAvailable(
                    ReleaseManifest(
                        versionCode = remoteCode,
                        versionName = remoteName,
                        apkUrl = apkUrl,
                        sha256 = sha256,
                        releaseNotes = notes,
                        publishedAt = publishedAt
                    )
                )
            } else {
                UpdateCheckResult.UpToDate(BuildConfig.VERSION_NAME, BuildConfig.VERSION_CODE)
            }
        } catch (ex: Exception) {
            UpdateCheckResult.Error(ex.localizedMessage ?: "Failed to check GitHub Releases")
        } finally {
            connection.disconnect()
        }
    }

    suspend fun downloadAndVerifyApk(
        manifest: ReleaseManifest,
        onProgress: (Int) -> Unit
    ): File = withContext(Dispatchers.IO) {
        if (!manifest.apkUrl.startsWith("https://")) {
            throw SecurityException("Only HTTPS APK downloads are allowed.")
        }

        val updatesDir = File(context.cacheDir, "updates").apply { mkdirs() }
        val targetApk = File(updatesDir, "jarvis-v${manifest.versionName}.apk")

        val connection = (URL(manifest.apkUrl).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            instanceFollowRedirects = true
            connectTimeout = 20_000
            readTimeout = 60_000
        }

        try {
            val code = connection.responseCode
            if (code !in 200..299) {
                throw IllegalStateException("APK download failed with HTTP $code")
            }
            val totalBytes = connection.contentLengthLong
            val digest = MessageDigest.getInstance("SHA-256")
            var downloaded = 0L

            connection.inputStream.use { input ->
                FileOutputStream(targetApk).use { output ->
                    val buffer = ByteArray(8192)
                    var read = input.read(buffer)
                    while (read != -1) {
                        output.write(buffer, 0, read)
                        digest.update(buffer, 0, read)
                        downloaded += read
                        if (totalBytes > 0L) {
                            val pct = ((downloaded * 100L) / totalBytes).toInt().coerceIn(0, 100)
                            onProgress(pct)
                        }
                        read = input.read(buffer)
                    }
                }
            }

            val actualHash = digest.digest().joinToString("") { "%02x".format(it) }
            if (manifest.sha256.isNotBlank() && !actualHash.equals(manifest.sha256, ignoreCase = true)) {
                targetApk.delete()
                throw SecurityException("SHA-256 verification failed. Update aborted for safety.")
            }

            onProgress(100)
            targetApk
        } finally {
            connection.disconnect()
        }
    }

    fun canInstallPackages(): Boolean = context.packageManager.canRequestPackageInstalls()

    fun openInstallPermissionSettings() {
        val intent = Intent(
            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
            Uri.parse("package:${context.packageName}")
        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
    }

    fun launchApkInstaller(apkFile: File) {
        val apkUri = FileProvider.getUriForFile(
            context,
            "${BuildConfig.APPLICATION_ID}.fileprovider",
            apkFile
        )
        val installIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(apkUri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(installIntent)
    }
}
