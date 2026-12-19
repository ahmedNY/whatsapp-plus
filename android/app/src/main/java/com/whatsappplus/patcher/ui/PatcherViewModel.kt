package com.whatsappplus.patcher.ui

import android.app.Application
import android.net.Uri
import android.provider.OpenableColumns
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.whatsappplus.patcher.core.ApkSignerHelper
import com.whatsappplus.patcher.core.PatchDefaultsConfig
import com.whatsappplus.patcher.core.PatchDescriptor
import com.whatsappplus.patcher.core.PatchOptions
import com.whatsappplus.patcher.core.PatchProgressListener
import com.whatsappplus.patcher.core.PatchResult
import com.whatsappplus.patcher.core.WhatsAppPatcherEngine
import com.whatsappplus.patcher.core.patches.WhatsAppPatches
import com.whatsappplus.patcher.installer.ApkInstaller
import com.whatsappplus.patcher.installer.InstalledWhatsAppInfo
import com.whatsappplus.patcher.installer.SplitApkMerger
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.io.File

sealed class SelectedApkSource {
    data object None : SelectedApkSource()
    data class StorageUri(val uri: Uri, val displayName: String) : SelectedApkSource()
    data class InstalledApp(val info: InstalledWhatsAppInfo) : SelectedApkSource()
}

data class PatcherUiState(
    val installedWhatsApp: InstalledWhatsAppInfo? = null,
    val rootAvailable: Boolean = false,
    val selectedSource: SelectedApkSource = SelectedApkSource.None,
    val patches: List<PatchDescriptor> = WhatsAppPatches.all.map { it.descriptor },
    val enabledPatchIds: Set<String> = WhatsAppPatches.all.filter { it.descriptor.defaultEnabled }.map { it.descriptor.id }.toSet(),
    val prefillProvider: String = "google",
    val prefillApiKey: String = "",
    val prefillBaseUrl: String = "",
    val prefillAutoTranscribe: Boolean = true,
    val prefillSummarize: Boolean = false,
    val isPatching: Boolean = false,
    val progress: Float = 0f,
    val statusText: String = "Select a WhatsApp APK to begin",
    val logs: List<String> = emptyList(),
    val lastResult: PatchResult? = null,
    val errorMessage: String? = null,
    val keystoreExists: Boolean = false
)

class PatcherViewModel(application: Application) : AndroidViewModel(application) {
    private val _uiState = MutableStateFlow(PatcherUiState())
    val uiState: StateFlow<PatcherUiState> = _uiState.asStateFlow()

    private val keystoreFile: File
        get() = File(getApplication<Application>().filesDir, "whatsapp-plus-keystore.p12")

    private val patchedDir: File
        get() = File(getApplication<Application>().cacheDir, "patched").apply { mkdirs() }

    init {
        refreshEnvironment()
    }

    fun refreshEnvironment() {
        viewModelScope.launch(Dispatchers.IO) {
            val installed = SplitApkMerger.findInstalledWhatsApp(getApplication())
            val root = ApkInstaller.isRootAvailable()
            _uiState.update {
                it.copy(
                    installedWhatsApp = installed,
                    rootAvailable = root,
                    keystoreExists = keystoreFile.exists()
                )
            }
        }
    }

    fun selectStorageApk(uri: Uri) {
        val ctx = getApplication<Application>()
        var name = "WhatsApp.apk"
        ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) name = c.getString(0) ?: name
        }
        _uiState.update {
            it.copy(
                selectedSource = SelectedApkSource.StorageUri(uri, name),
                lastResult = null,
                errorMessage = null,
                statusText = "Ready to patch $name"
            )
        }
    }

    fun selectInstalledWhatsApp() {
        val info = _uiState.value.installedWhatsApp ?: return
        _uiState.update {
            it.copy(
                selectedSource = SelectedApkSource.InstalledApp(info),
                lastResult = null,
                errorMessage = null,
                statusText = "Ready to patch installed WhatsApp ${info.versionName}"
            )
        }
    }

    fun togglePatch(patchId: String) {
        val patch = _uiState.value.patches.find { it.id == patchId } ?: return
        if (patch.required) return
        _uiState.update { state ->
            val next = state.enabledPatchIds.toMutableSet()
            if (!next.add(patchId)) next.remove(patchId)
            state.copy(enabledPatchIds = next)
        }
    }

    fun updatePrefill(
        provider: String = _uiState.value.prefillProvider,
        apiKey: String = _uiState.value.prefillApiKey,
        baseUrl: String = _uiState.value.prefillBaseUrl,
        autoTranscribe: Boolean = _uiState.value.prefillAutoTranscribe,
        summarize: Boolean = _uiState.value.prefillSummarize
    ) {
        _uiState.update {
            it.copy(
                prefillProvider = provider,
                prefillApiKey = apiKey,
                prefillBaseUrl = baseUrl,
                prefillAutoTranscribe = autoTranscribe,
                prefillSummarize = summarize
            )
        }
    }

    fun startPatching() {
        val state = _uiState.value
        if (state.isPatching || state.selectedSource is SelectedApkSource.None) return

        viewModelScope.launch(Dispatchers.IO) {
            _uiState.update {
                it.copy(
                    isPatching = true,
                    progress = 0.02f,
                    statusText = "Preparing input APK...",
                    logs = listOf("Starting WhatsApp Plus Patcher..."),
                    lastResult = null,
                    errorMessage = null
                )
            }

            fun appendLog(msg: String) {
                _uiState.update { it.copy(logs = it.logs + msg) }
            }

            try {
                val ctx = getApplication<Application>()
                val inputApk = File(patchedDir, "input-whatsapp.apk")
                when (val src = state.selectedSource) {
                    is SelectedApkSource.StorageUri -> {
                        appendLog("Copying ${src.displayName} into working directory...")
                        ctx.contentResolver.openInputStream(src.uri)?.use { input ->
                            inputApk.outputStream().use { output -> input.copyTo(output) }
                        } ?: error("Unable to read selected APK")
                    }
                    is SelectedApkSource.InstalledApp -> {
                        SplitApkMerger.prepareInstalledApk(src.info, inputApk, ::appendLog)
                    }
                    SelectedApkSource.None -> error("No APK selected")
                }

                appendLog("Loading embedded extension.dex from assets...")
                val extDexBytes = ctx.assets.open("extension.dex").use { it.readBytes() }
                appendLog("Loaded extension.dex (${extDexBytes.size / 1024} KB)")

                appendLog("Loading local signing keystore...")
                val creds = ApkSignerHelper.getOrCreateLocalKeystore(keystoreFile)

                val outputApk = File(patchedDir, "WhatsApp-Plus-patched.apk")
                val engine = WhatsAppPatcherEngine()
                val defaults = PatchDefaultsConfig(
                    provider = state.prefillProvider,
                    apiKey = state.prefillApiKey.trim(),
                    baseUrl = state.prefillBaseUrl.trim(),
                    autoTranscribe = state.prefillAutoTranscribe,
                    summarize = state.prefillSummarize,
                    notifyTranscript = state.enabledPatchIds.contains("transcript-notifications")
                )

                val result = engine.patchApk(
                    inputApk = inputApk,
                    outputApk = outputApk,
                    options = PatchOptions(
                        enabledPatchIds = state.enabledPatchIds,
                        defaultsConfig = defaults,
                        extensionDexBytes = extDexBytes
                    ),
                    signingCredentials = creds,
                    listener = object : PatchProgressListener {
                        override fun onProgress(fraction: Float, message: String) {
                            _uiState.update { it.copy(progress = fraction, statusText = message) }
                        }
                        override fun onLog(message: String) {
                            appendLog(message)
                        }
                    }
                )

                inputApk.delete()
                _uiState.update {
                    it.copy(
                        isPatching = false,
                        progress = 1f,
                        statusText = "Patched successfully (${result.appliedMatches.size} hooks injected)",
                        lastResult = result,
                        keystoreExists = keystoreFile.exists()
                    )
                }
            } catch (t: Throwable) {
                appendLog("ERROR: ${t.message ?: t.javaClass.simpleName}")
                _uiState.update {
                    it.copy(
                        isPatching = false,
                        statusText = "Patching failed",
                        errorMessage = t.message ?: t.toString()
                    )
                }
            }
        }
    }

    fun installPatchedNonRoot() {
        val file = _uiState.value.lastResult?.outputApk ?: return
        ApkInstaller.launchNonRootInstall(getApplication(), file)
    }

    fun exportPatchedApk(targetUri: Uri) {
        val file = _uiState.value.lastResult?.outputApk ?: return
        viewModelScope.launch(Dispatchers.IO) {
            try {
                getApplication<Application>().contentResolver.openOutputStream(targetUri)?.use { out ->
                    file.inputStream().use { it.copyTo(out) }
                }
                _uiState.update { it.copy(logs = it.logs + "Exported patched APK to selected location.") }
            } catch (t: Throwable) {
                _uiState.update { it.copy(errorMessage = "Export failed: ${t.message}") }
            }
        }
    }

    fun mountPatchedRoot() {
        val file = _uiState.value.lastResult?.outputApk ?: return
        val installed = _uiState.value.installedWhatsApp ?: return
        viewModelScope.launch(Dispatchers.IO) {
            val res = ApkInstaller.mountWithRoot(file, installed.baseApkPath) { msg ->
                _uiState.update { it.copy(logs = it.logs + msg) }
            }
            res.onFailure { err ->
                _uiState.update { it.copy(errorMessage = err.message) }
            }
        }
    }

    fun regenerateKeystore() {
        viewModelScope.launch(Dispatchers.IO) {
            keystoreFile.delete()
            ApkSignerHelper.getOrCreateLocalKeystore(keystoreFile)
            _uiState.update {
                it.copy(
                    keystoreExists = keystoreFile.exists(),
                    logs = it.logs + "Generated fresh RSA-2048 local signing keystore."
                )
            }
        }
    }

    fun clearPatchedCache() {
        viewModelScope.launch(Dispatchers.IO) {
            patchedDir.listFiles()?.forEach { it.delete() }
            _uiState.update { it.copy(lastResult = null, logs = it.logs + "Cleared temporary patched APKs.") }
        }
    }
}
