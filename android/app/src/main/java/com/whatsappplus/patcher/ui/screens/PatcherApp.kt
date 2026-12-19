package com.whatsappplus.patcher.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Build
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Dashboard
import androidx.compose.material.icons.filled.FolderOpen
import androidx.compose.material.icons.filled.InstallMobile
import androidx.compose.material.icons.filled.SaveAlt
import androidx.compose.material.icons.filled.Security
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.whatsappplus.patcher.ui.PatcherUiState
import com.whatsappplus.patcher.ui.PatcherViewModel
import com.whatsappplus.patcher.ui.SelectedApkSource

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PatcherApp(
    viewModel: PatcherViewModel,
    onPickApkFromStorage: () -> Unit,
    onExportApk: () -> Unit
) {
    val state by viewModel.uiState.collectAsState()
    var selectedTab by remember { mutableIntStateOf(0) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Text(
                        text = "WhatsApp Plus Patcher",
                        fontWeight = FontWeight.Bold
                    )
                }
            )
        },
        bottomBar = {
            NavigationBar {
                NavigationBarItem(
                    selected = selectedTab == 0,
                    onClick = { selectedTab = 0 },
                    icon = { Icon(Icons.Default.Dashboard, contentDescription = "Dashboard") },
                    label = { Text("Dashboard") }
                )
                NavigationBarItem(
                    selected = selectedTab == 1,
                    onClick = { selectedTab = 1 },
                    icon = { Icon(Icons.Default.Build, contentDescription = "Patcher") },
                    label = { Text("Patcher") }
                )
                NavigationBarItem(
                    selected = selectedTab == 2,
                    onClick = { selectedTab = 2 },
                    icon = { Icon(Icons.Default.Settings, contentDescription = "Settings") },
                    label = { Text("Settings") }
                )
            }
        }
    ) { innerPadding ->
        Box(modifier = Modifier.padding(innerPadding).fillMaxSize()) {
            when (selectedTab) {
                0 -> DashboardTab(
                    state = state,
                    onGoToPatcher = { selectedTab = 1 },
                    onRefresh = { viewModel.refreshEnvironment() }
                )
                1 -> PatcherTab(
                    state = state,
                    onPickStorage = onPickApkFromStorage,
                    onPickInstalled = { viewModel.selectInstalledWhatsApp() },
                    onTogglePatch = { viewModel.togglePatch(it) },
                    onStartPatch = { viewModel.startPatching() },
                    onInstallNonRoot = { viewModel.installPatchedNonRoot() },
                    onExportApk = onExportApk,
                    onMountRoot = { viewModel.mountPatchedRoot() }
                )
                2 -> SettingsTab(
                    state = state,
                    viewModel = viewModel
                )
            }
        }
    }
}

@Composable
private fun DashboardTab(
    state: PatcherUiState,
    onGoToPatcher: () -> Unit,
    onRefresh: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Card(
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = "Embedded AI for WhatsApp",
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onPrimaryContainer
                )
                Text(
                    text = "Patch WhatsApp directly on your phone to embed multi-provider AI voice-note transcription, summaries, inline bubble transcripts, and in-app Settings — no Node.js or PC required.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onPrimaryContainer
                )
                Spacer(Modifier.height(4.dp))
                Button(onClick = onGoToPatcher) {
                    Icon(Icons.Default.Build, contentDescription = null)
                    Spacer(Modifier.width(8.dp))
                    Text("Open Patcher")
                }
            }
        }

        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Device Status", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                val wa = state.installedWhatsApp
                Text(
                    text = if (wa != null) {
                        "Installed WhatsApp: v${wa.versionName} (${if (wa.isSplit) "${wa.splitApkPaths.size + 1} split APKs" else "single APK"})"
                    } else {
                        "Installed WhatsApp: Not detected (pick a .apk from storage)"
                    },
                    style = MaterialTheme.typography.bodyMedium
                )
                Text(
                    text = "Root Mount Mode: ${if (state.rootAvailable) "Available (su detected)" else "Unavailable (Non-Root install & export ready)"}",
                    style = MaterialTheme.typography.bodyMedium
                )
                Text(
                    text = "Local Signing Keystore: ${if (state.keystoreExists) "Ready" else "Will be generated on first patch"}",
                    style = MaterialTheme.typography.bodyMedium
                )
                OutlinedButton(onClick = onRefresh, modifier = Modifier.padding(top = 6.dp)) {
                    Text("Refresh Status")
                }
            }
        }

        state.lastResult?.let { res ->
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.CheckCircle, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                        Spacer(Modifier.width(8.dp))
                        Text("Last Patch Succeeded", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                    }
                    Text("Injected DEX: ${res.injectedDexName}", style = MaterialTheme.typography.bodySmall)
                    Text("Hooks Applied: ${res.appliedMatches.size} across ${res.modifiedDexFiles.size} DEX file(s)", style = MaterialTheme.typography.bodySmall)
                    Text("Time: ${res.elapsedMs / 1000.0}s", style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }
}

@Composable
private fun PatcherTab(
    state: PatcherUiState,
    onPickStorage: () -> Unit,
    onPickInstalled: () -> Unit,
    onTogglePatch: (String) -> Unit,
    onStartPatch: () -> Unit,
    onInstallNonRoot: () -> Unit,
    onExportApk: () -> Unit,
    onMountRoot: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // Step 1: Select APK
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("1. Select WhatsApp APK", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                val selectedLabel = when (val src = state.selectedSource) {
                    SelectedApkSource.None -> "No APK selected"
                    is SelectedApkSource.StorageUri -> "Storage: ${src.displayName}"
                    is SelectedApkSource.InstalledApp -> "Installed: com.whatsapp v${src.info.versionName}"
                }
                Text(selectedLabel, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilledTonalButton(onClick = onPickStorage, enabled = !state.isPatching) {
                        Icon(Icons.Default.FolderOpen, contentDescription = null)
                        Spacer(Modifier.width(6.dp))
                        Text("Pick APK")
                    }
                    if (state.installedWhatsApp != null) {
                        OutlinedButton(onClick = onPickInstalled, enabled = !state.isPatching) {
                            Text("Use Installed")
                        }
                    }
                }
            }
        }

        // Step 2: Select Patches
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    "2. Select Patches (${state.enabledPatchIds.size}/${state.patches.size})",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold
                )
                state.patches.forEach { patch ->
                    val checked = patch.required || state.enabledPatchIds.contains(patch.id)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Checkbox(
                            checked = checked,
                            onCheckedChange = { onTogglePatch(patch.id) },
                            enabled = !patch.required && !state.isPatching
                        )
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = patch.name + if (patch.required) " (Required)" else "",
                                style = MaterialTheme.typography.bodyMedium,
                                fontWeight = FontWeight.Medium
                            )
                            Text(
                                text = patch.description,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                }
            }
        }

        // Step 3: Patch action & live log console
        Button(
            onClick = onStartPatch,
            enabled = !state.isPatching && state.selectedSource !is SelectedApkSource.None,
            modifier = Modifier.fillMaxWidth().height(50.dp)
        ) {
            Icon(Icons.Default.Build, contentDescription = null)
            Spacer(Modifier.width(8.dp))
            Text(if (state.isPatching) "Patching on-device..." else "Patch WhatsApp APK")
        }

        if (state.isPatching || state.logs.isNotEmpty()) {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(state.statusText, style = MaterialTheme.typography.labelLarge)
                    LinearProgressIndicator(
                        progress = { state.progress },
                        modifier = Modifier.fillMaxWidth()
                    )
                    state.errorMessage?.let { err ->
                        Text(err, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                    }
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 100.dp, max = 220.dp)
                            .background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(8.dp))
                            .padding(10.dp)
                    ) {
                        LazyColumn {
                            items(state.logs) { line ->
                                Text(
                                    text = line,
                                    fontFamily = FontFamily.Monospace,
                                    fontSize = 11.sp,
                                    lineHeight = 15.sp
                                )
                            }
                        }
                    }
                }
            }
        }

        // Step 4: Install / Export / Root Mount
        if (state.lastResult != null && !state.isPatching) {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("3. Install or Export Patched APK", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = onInstallNonRoot) {
                            Icon(Icons.Default.InstallMobile, contentDescription = null)
                            Spacer(Modifier.width(6.dp))
                            Text("Install")
                        }
                        FilledTonalButton(onClick = onExportApk) {
                            Icon(Icons.Default.SaveAlt, contentDescription = null)
                            Spacer(Modifier.width(6.dp))
                            Text("Export")
                        }
                    }
                    if (state.rootAvailable && state.installedWhatsApp != null) {
                        OutlinedButton(onClick = onMountRoot, modifier = Modifier.fillMaxWidth()) {
                            Icon(Icons.Default.Security, contentDescription = null)
                            Spacer(Modifier.width(6.dp))
                            Text("Mount with Root (Preserves Play Store Signature)")
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SettingsTab(
    state: PatcherUiState,
    viewModel: PatcherViewModel
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Optional Pre-Fill AI Defaults", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text(
                    "Optionally bundle initial AI settings into the patched APK. You can also configure or change these anytime inside WhatsApp Settings -> WhatsApp Plus AI.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                OutlinedTextField(
                    value = state.prefillProvider,
                    onValueChange = { viewModel.updatePrefill(provider = it) },
                    label = { Text("Provider ID (google, openai, groq, openrouter, openai-compatible...)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = state.prefillApiKey,
                    onValueChange = { viewModel.updatePrefill(apiKey = it) },
                    label = { Text("API Key (optional)") },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = state.prefillBaseUrl,
                    onValueChange = { viewModel.updatePrefill(baseUrl = it) },
                    label = { Text("Custom Base URL (optional)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("Auto-transcribe incoming voice notes")
                    Switch(
                        checked = state.prefillAutoTranscribe,
                        onCheckedChange = { viewModel.updatePrefill(autoTranscribe = it) }
                    )
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("Summarize voice notes")
                    Switch(
                        checked = state.prefillSummarize,
                        onCheckedChange = { viewModel.updatePrefill(summarize = it) }
                    )
                }
            }
        }

        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Signing Keystore & Storage", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text(
                    "Local RSA-2048 Keystore: ${if (state.keystoreExists) "Active" else "Not created yet"}",
                    style = MaterialTheme.typography.bodyMedium
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = { viewModel.regenerateKeystore() }) {
                        Text("Regenerate Keystore")
                    }
                    OutlinedButton(onClick = { viewModel.clearPatchedCache() }) {
                        Text("Clear Cache")
                    }
                }
            }
        }
    }
}
