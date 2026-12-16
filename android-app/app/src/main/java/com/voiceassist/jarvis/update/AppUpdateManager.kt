package com.voiceassist.jarvis.update

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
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

sealed class ApkCompatibilityResult {
    data object Compatible : ApkCompatibilityResult()
    data class SignatureMismatch(val installedCert: String, val apkCert: String) : ApkCompatibilityResult()
    data class Error(val reason: String) : ApkCompatibilityResult()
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
                "GitHub repo set nahi hai. GitHub Actions se build hua APK install karein taaki auto-update link ho sake."
            )
        }

        // 1. Primary: fetch latest version.json with cache-busting so CDN/device never serves stale JSON
        val primaryResult = fetchManifestFromUrl("${manifestUrl()}?t=${System.currentTimeMillis()}")
        if (primaryResult != null) {
            return@withContext evaluateManifest(primaryResult)
        }

        // 2. Fallback: query GitHub Releases REST API directly in case /releases/latest redirect or version.json lagged
        val apiResult = fetchManifestFromGitHubApi(repo)
        if (apiResult != null) {
            return@withContext evaluateManifest(apiResult)
        }

        UpdateCheckResult.Error(
            "GitHub Release nahi mila (404/network). Check karein: (1) GitHub repo Public ho, (2) GitHub Actions tab me APK build green ho."
        )
    }

    private fun evaluateManifest(manifest: ReleaseManifest): UpdateCheckResult {
        if (!manifest.apkUrl.startsWith("https://")) {
            return UpdateCheckResult.Error("Blocked insecure APK URL (HTTPS required).")
        }
        return if (manifest.versionCode > BuildConfig.VERSION_CODE) {
            UpdateCheckResult.UpdateAvailable(manifest)
        } else {
            UpdateCheckResult.UpToDate(BuildConfig.VERSION_NAME, BuildConfig.VERSION_CODE)
        }
    }

    private fun fetchManifestFromUrl(urlString: String): ReleaseManifest? {
        val connection = (URL(urlString).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            useCaches = false
            instanceFollowRedirects = true
            connectTimeout = 15_000
            readTimeout = 15_000
            setRequestProperty("Accept", "application/json")
            setRequestProperty("Cache-Control", "no-cache, no-store, must-revalidate")
            setRequestProperty("Pragma", "no-cache")
            setRequestProperty("User-Agent", "JarvisAndroidUpdater/${BuildConfig.VERSION_NAME}")
        }
        return try {
            if (connection.responseCode !in 200..299) return null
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
            ReleaseManifest(
                versionCode = remoteCode,
                versionName = remoteName,
                apkUrl = apkUrl,
                sha256 = sha256,
                releaseNotes = notes,
                publishedAt = publishedAt
            )
        } catch (_: Exception) {
            null
        } finally {
            connection.disconnect()
        }
    }

    private fun fetchManifestFromGitHubApi(repo: String): ReleaseManifest? {
        val apiUrl = "https://api.github.com/repos/$repo/releases/latest"
        val connection = (URL(apiUrl).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            useCaches = false
            instanceFollowRedirects = true
            connectTimeout = 15_000
            readTimeout = 15_000
            setRequestProperty("Accept", "application/vnd.github+json")
            setRequestProperty("Cache-Control", "no-cache")
            setRequestProperty("User-Agent", "JarvisAndroidUpdater/${BuildConfig.VERSION_NAME}")
        }
        return try {
            if (connection.responseCode !in 200..299) return null
            val raw = connection.inputStream.bufferedReader().use { it.readText() }
            val release = JSONObject(raw)
            val assets = release.optJSONArray("assets") ?: return null

            var versionJsonUrl: String? = null
            var apkDownloadUrl: String? = null
            for (i in 0 until assets.length()) {
                val asset = assets.optJSONObject(i) ?: continue
                val name = asset.optString("name")
                val dl = asset.optString("browser_download_url").trim()
                if (name == "version.json" && dl.startsWith("https://")) {
                    versionJsonUrl = dl
                } else if (name.endsWith(".apk") && dl.startsWith("https://")) {
                    apkDownloadUrl = dl
                }
            }

            if (versionJsonUrl != null) {
                fetchManifestFromUrl("$versionJsonUrl?t=${System.currentTimeMillis()}")?.let { return it }
            }

            if (apkDownloadUrl == null) return null
            val tag = release.optString("tag_name", "").removePrefix("v").trim()
            val runNum = tag.substringAfterLast('.').toIntOrNull() ?: return null
            ReleaseManifest(
                versionCode = 100 + runNum,
                versionName = tag.ifBlank { "1.0.$runNum" },
                apkUrl = apkDownloadUrl,
                sha256 = "",
                releaseNotes = release.optString("name", "Latest GitHub Release $tag"),
                publishedAt = release.optString("published_at", "")
            )
        } catch (_: Exception) {
            null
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
        // Clean stale cached APKs so Android Package Installer never reads a corrupt partial file
        updatesDir.listFiles()?.forEach { existing ->
            if (existing.name.endsWith(".apk") || existing.name.endsWith(".tmp")) {
                existing.delete()
            }
        }

        val tempFile = File(updatesDir, "jarvis-v${manifest.versionName}.apk.tmp")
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
            val magicHeader = ByteArray(4)
            var magicRead = 0

            connection.inputStream.use { input ->
                FileOutputStream(tempFile).use { output ->
                    val buffer = ByteArray(8192)
                    var read = input.read(buffer)
                    while (read != -1) {
                        if (magicRead < 4) {
                            val toCopy = minOf(4 - magicRead, read)
                            System.arraycopy(buffer, 0, magicHeader, magicRead, toCopy)
                            magicRead += toCopy
                        }
                        output.write(buffer, 0, read)
                        digest.update(buffer, 0, read)
                        downloaded += read
                        if (totalBytes > 0L) {
                            val pct = ((downloaded * 100L) / totalBytes).toInt().coerceIn(0, 100)
                            onProgress(pct)
                        }
                        read = input.read(buffer)
                    }
                    output.fd.sync()
                }
            }

            // Confirm valid APK/ZIP header (PK\x03\x04) so HTML error pages are rejected immediately
            val isZipMagic = magicRead == 4 &&
                magicHeader[0] == 0x50.toByte() &&
                magicHeader[1] == 0x4B.toByte() &&
                magicHeader[2] == 0x03.toByte() &&
                magicHeader[3] == 0x04.toByte()
            if (!isZipMagic || downloaded < 10_000L) {
                tempFile.delete()
                throw IllegalStateException("Downloaded file is not a valid Android APK.")
            }

            val actualHash = digest.digest().joinToString("") { "%02x".format(it) }
            if (manifest.sha256.isNotBlank() && !actualHash.equals(manifest.sha256, ignoreCase = true)) {
                tempFile.delete()
                throw SecurityException("SHA-256 verification failed. Update aborted for safety.")
            }

            if (targetApk.exists()) targetApk.delete()
            if (!tempFile.renameTo(targetApk)) {
                tempFile.copyTo(targetApk, overwrite = true)
                tempFile.delete()
            }

            onProgress(100)
            targetApk
        } finally {
            connection.disconnect()
        }
    }

    /**
     * Checks package name, versionCode, and signing certificate against the installed app
     * before launching Android's Package Installer so signature conflicts are caught cleanly.
     */
    fun inspectApkCompatibility(apkFile: File): ApkCompatibilityResult {
        val pm = context.packageManager
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            PackageManager.GET_SIGNING_CERTIFICATES
        } else {
            @Suppress("DEPRECATION")
            PackageManager.GET_SIGNATURES
        }

        val archiveInfo: PackageInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.getPackageArchiveInfo(apkFile.absolutePath, PackageManager.PackageInfoFlags.of(flags.toLong()))
        } else {
            @Suppress("DEPRECATION")
            pm.getPackageArchiveInfo(apkFile.absolutePath, flags)
        } ?: return ApkCompatibilityResult.Error("APK file parse nahi ho paya (corrupt ya incomplete file).")

        if (archiveInfo.packageName != context.packageName) {
            return ApkCompatibilityResult.Error(
                "Package ID mismatch: installed=${context.packageName}, apk=${archiveInfo.packageName}"
            )
        }

        val installedInfo: PackageInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.getPackageInfo(context.packageName, PackageManager.PackageInfoFlags.of(flags.toLong()))
        } else {
            @Suppress("DEPRECATION")
            pm.getPackageInfo(context.packageName, flags)
        }

        val installedCode = packageVersionCode(installedInfo)
        val archiveCode = packageVersionCode(archiveInfo)
        if (archiveCode < installedCode) {
            return ApkCompatibilityResult.Error(
                "Downloaded APK (build $archiveCode) installed version (build $installedCode) se purana hai."
            )
        }

        val installedCerts = extractCertDigests(installedInfo)
        val archiveCerts = extractCertDigests(archiveInfo)
        if (installedCerts.isNotEmpty() && archiveCerts.isNotEmpty() && installedCerts.intersect(archiveCerts).isEmpty()) {
            return ApkCompatibilityResult.SignatureMismatch(
                installedCert = installedCerts.first().take(16),
                apkCert = archiveCerts.first().take(16)
            )
        }

        return ApkCompatibilityResult.Compatible
    }

    private fun packageVersionCode(info: PackageInfo): Long =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            info.longVersionCode
        } else {
            @Suppress("DEPRECATION")
            info.versionCode.toLong()
        }

    private fun extractCertDigests(info: PackageInfo): Set<String> {
        val signatures = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val signingInfo = info.signingInfo
            when {
                signingInfo == null -> emptyArray()
                signingInfo.hasMultipleSigners() -> signingInfo.apkContentsSigners
                else -> signingInfo.signingCertificateHistory
            }
        } else {
            @Suppress("DEPRECATION")
            info.signatures ?: emptyArray()
        }
        val md = MessageDigest.getInstance("SHA-256")
        return signatures.map { sig ->
            md.reset()
            md.digest(sig.toByteArray()).joinToString("") { "%02x".format(it) }
        }.toSet()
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
            clipData = ClipData.newRawUri("Jarvis Update APK", apkUri)
            putExtra(Intent.EXTRA_NOT_UNKNOWN_SOURCE, true)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
        context.startActivity(installIntent)
    }

    fun openUninstallSelf() {
        val intent = Intent(Intent.ACTION_DELETE, Uri.parse("package:${context.packageName}")).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
    }

    fun openApkDownloadInBrowser(apkUrl: String) {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(apkUrl)).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
    }
}
