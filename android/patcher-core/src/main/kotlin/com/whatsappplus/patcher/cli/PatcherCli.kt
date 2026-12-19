package com.whatsappplus.patcher.cli

import com.whatsappplus.patcher.core.ApkSignerHelper
import com.whatsappplus.patcher.core.PatchOptions
import com.whatsappplus.patcher.core.PatchProgressListener
import com.whatsappplus.patcher.core.WhatsAppPatcherEngine
import java.io.File

/**
 * Desktop CLI wrapper to run and verify the exact on-device WhatsAppPatcherEngine against WhatsApp.apk.
 */
fun main(args: Array<String>) {
    var inputPath: String? = null
    var outputPath: String? = null
    var extensionDexPath: String? = null
    var keystorePath: String? = null

    var i = 0
    while (i < args.size) {
        when (args[i]) {
            "--input", "-i" -> inputPath = args.getOrNull(++i)
            "--output", "-o" -> outputPath = args.getOrNull(++i)
            "--extension-dex", "-e" -> extensionDexPath = args.getOrNull(++i)
            "--keystore", "-k" -> keystorePath = args.getOrNull(++i)
        }
        i++
    }

    if (inputPath == null || outputPath == null) {
        System.err.println("Usage: PatcherCli --input <WhatsApp.apk> --output <WhatsApp-patched.apk> [--extension-dex <extension.dex>] [--keystore <keystore.p12>]")
        kotlin.system.exitProcess(1)
    }

    val inputApk = File(inputPath)
    val outputApk = File(outputPath)
    require(inputApk.exists()) { "Input APK not found: ${inputApk.absolutePath}" }

    val extBytes = if (extensionDexPath != null) {
        File(extensionDexPath).readBytes()
    } else {
        WhatsAppPatcherEngine::class.java.getResourceAsStream("/extension.dex")?.readBytes()
            ?: error("Bundled /extension.dex not found in resources; run :extension:buildExtensionDex first or pass --extension-dex")
    }

    val ksFile = File(keystorePath ?: File(outputApk.parentFile ?: File("."), "whatsapp-plus-debug.p12").absolutePath)
    val creds = ApkSignerHelper.getOrCreateLocalKeystore(ksFile)

    val engine = WhatsAppPatcherEngine()
    val result = engine.patchApk(
        inputApk = inputApk,
        outputApk = outputApk,
        options = PatchOptions(extensionDexBytes = extBytes),
        signingCredentials = creds,
        listener = object : PatchProgressListener {
            override fun onProgress(fraction: Float, message: String) {
                println(String.format("[%3d%%] %s", (fraction * 100).toInt(), message))
            }
            override fun onLog(message: String) {
                println("  $message")
            }
        }
    )

    println("\n=== PATCH SUMMARY ===")
    println("Output APK   : ${result.outputApk.absolutePath}")
    println("Injected DEX : ${result.injectedDexName}")
    println("Modified DEX : ${result.modifiedDexFiles.sorted().joinToString()}")
    println("Hooks Applied: ${result.appliedMatches.size}")
    for (m in result.appliedMatches) {
        println("  - [${m.patchId}] ${m.dexName}: ${m.className}->${m.methodName}")
    }
    println("Elapsed      : ${result.elapsedMs}ms")
}
