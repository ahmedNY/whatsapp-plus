package com.whatsappplus.patcher

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import com.whatsappplus.patcher.ui.PatcherViewModel
import com.whatsappplus.patcher.ui.screens.PatcherApp
import com.whatsappplus.patcher.ui.theme.WhatsAppPlusPatcherTheme

class MainActivity : ComponentActivity() {
    private val viewModel: PatcherViewModel by viewModels()

    private val openApkLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) {
            viewModel.selectStorageApk(uri)
        }
    }

    private val exportApkLauncher = registerForActivityResult(
        ActivityResultContracts.CreateDocument("application/vnd.android.package-archive")
    ) { uri ->
        if (uri != null) {
            viewModel.exportPatchedApk(uri)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            WhatsAppPlusPatcherTheme {
                PatcherApp(
                    viewModel = viewModel,
                    onPickApkFromStorage = {
                        openApkLauncher.launch(arrayOf("application/vnd.android.package-archive", "application/octet-stream", "*/*"))
                    },
                    onExportApk = {
                        exportApkLauncher.launch("WhatsApp-Plus-patched.apk")
                    }
                )
            }
        }
    }
}
