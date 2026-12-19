package com.whatsappplus.patcher.installer

import android.content.Context
import android.content.pm.PackageManager
import com.whatsappplus.patcher.core.AlignedApkZipWriter
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipFile

data class InstalledWhatsAppInfo(
    val packageName: String,
    val versionName: String,
    val versionCode: Long,
    val baseApkPath: String,
    val splitApkPaths: List<String>
) {
    val isSplit: Boolean get() = splitApkPaths.isNotEmpty()
}

/**
 * Inspects installed `com.whatsapp` and merges split APKs (base + split_config.*)
 * into a single patchable APK when needed.
 */
object SplitApkMerger {
    const val WHATSAPP_PACKAGE = "com.whatsapp"

    fun findInstalledWhatsApp(context: Context): InstalledWhatsAppInfo? {
        return try {
            val pm = context.packageManager
            val pkgInfo = pm.getPackageInfo(WHATSAPP_PACKAGE, 0)
            val appInfo = pkgInfo.applicationInfo ?: return null
            val splits = appInfo.splitSourceDirs?.toList() ?: emptyList()
            val vCode = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.P) {
                pkgInfo.longVersionCode
            } else {
                @Suppress("DEPRECATION")
                pkgInfo.versionCode.toLong()
            }
            InstalledWhatsAppInfo(
                packageName = WHATSAPP_PACKAGE,
                versionName = pkgInfo.versionName ?: "unknown",
                versionCode = vCode,
                baseApkPath = appInfo.sourceDir,
                splitApkPaths = splits
            )
        } catch (_: PackageManager.NameNotFoundException) {
            null
        } catch (_: Throwable) {
            null
        }
    }

    /**
     * Copies a standalone APK or merges base + split APKs into `targetApk`.
     */
    fun prepareInstalledApk(
        info: InstalledWhatsAppInfo,
        targetApk: File,
        onLog: (String) -> Unit
    ): File {
        targetApk.parentFile?.mkdirs()
        if (!info.isSplit) {
            onLog("Copying standalone installed base APK (${info.versionName})...")
            File(info.baseApkPath).copyTo(targetApk, overwrite = true)
            return targetApk
        }

        onLog("Merging base.apk + ${info.splitApkPaths.size} split APK(s)...")
        val allApks = listOf(File(info.baseApkPath)) + info.splitApkPaths.map { File(it) }
        val writtenNames = mutableSetOf<String>()

        AlignedApkZipWriter(targetApk).use { writer ->
            for (apk in allApks) {
                if (!apk.exists()) continue
                onLog("  Adding ${apk.name}...")
                ZipFile(apk).use { zip ->
                    val entries = zip.entries()
                    while (entries.hasMoreElements()) {
                        val e = entries.nextElement()
                        if (e.isDirectory) continue
                        val name = e.name
                        if (name.startsWith("META-INF/") && (name.endsWith(".SF") || name.endsWith(".RSA") || name.endsWith(".DSA") || name.endsWith(".EC") || name == "META-INF/MANIFEST.MF")) {
                            continue
                        }
                        if (writtenNames.add(name)) {
                            val bytes = zip.getInputStream(e).readBytes()
                            writer.writeEntry(name, bytes, stored = (e.method == ZipEntry.STORED))
                        }
                    }
                }
            }
        }
        onLog("Merged APK ready (${targetApk.length() / (1024 * 1024)} MB)")
        return targetApk
    }
}
