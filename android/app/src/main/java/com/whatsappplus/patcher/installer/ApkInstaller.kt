package com.whatsappplus.patcher.installer

import android.content.Context
import android.content.Intent
import androidx.core.content.FileProvider
import java.io.File

/**
 * Handles Non-Root APK installation (via FileProvider / PackageInstaller) and
 * Root Mount installation (via `su` bind-mount + Magisk/KernelSU service.d script).
 */
object ApkInstaller {

    fun isRootAvailable(): Boolean {
        return try {
            val proc = Runtime.getRuntime().exec(arrayOf("su", "-c", "id"))
            val out = proc.inputStream.bufferedReader().readText()
            proc.waitFor() == 0 && out.contains("uid=0")
        } catch (_: Throwable) {
            false
        }
    }

    fun launchNonRootInstall(context: Context, apkFile: File) {
        val uri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            apkFile
        )
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
    }

    /**
     * Root Mount mode (like ReVanced Manager): copies the patched APK to `/data/adb/whatsapp-plus/base.apk`,
     * bind-mounts it over the installed Play Store `com.whatsapp` base.apk, and installs a boot script
     * in `/data/adb/service.d/whatsapp_plus_mount.sh` so the mount persists across reboots.
     */
    fun mountWithRoot(
        patchedApk: File,
        installedBaseApkPath: String,
        onLog: (String) -> Unit
    ): Result<Unit> {
        return try {
            val persistDir = "/data/adb/whatsapp-plus"
            val persistApk = "$persistDir/base.apk"
            val serviceScript = "/data/adb/service.d/whatsapp_plus_mount.sh"

            val mountCmd = """
                set -e
                mkdir -p "$persistDir" /data/adb/service.d
                cp "${patchedApk.absolutePath}" "$persistApk"
                chmod 644 "$persistApk"
                chown system:system "$persistApk" 2>/dev/null || true
                chcon u:object_r:apk_data_file:s0 "$persistApk" 2>/dev/null || true
                am force-stop com.whatsapp || true
                umount -l "$installedBaseApkPath" 2>/dev/null || true
                mount -o bind "$persistApk" "$installedBaseApkPath"
                cat << 'EOF' > "$serviceScript"
                #!/system/bin/sh
                while [ "$(getprop sys.boot_completed)" != "1" ]; do sleep 2; done
                BASE_PATH=$(pm path com.whatsapp | head -n 1 | cut -d: -f2)
                if [ -n "${'$'}BASE_PATH" ] && [ -f "$persistApk" ]; then
                  mount -o bind "$persistApk" "${'$'}BASE_PATH"
                fi
                EOF
                chmod 755 "$serviceScript"
            """.trimIndent()

            onLog("Executing root bind-mount over $installedBaseApkPath...")
            val proc = Runtime.getRuntime().exec(arrayOf("su", "-c", mountCmd))
            val err = proc.errorStream.bufferedReader().readText()
            val code = proc.waitFor()
            if (code != 0) {
                Result.failure(IllegalStateException("Root mount failed (exit $code): $err"))
            } else {
                onLog("Root mount active & boot persistence script installed.")
                Result.success(Unit)
            }
        } catch (t: Throwable) {
            Result.failure(t)
        }
    }
}
