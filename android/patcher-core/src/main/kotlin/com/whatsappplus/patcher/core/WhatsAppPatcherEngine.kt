package com.whatsappplus.patcher.core

import com.android.tools.smali.dexlib2.Opcodes
import com.android.tools.smali.dexlib2.builder.MutableMethodImplementation
import com.android.tools.smali.dexlib2.dexbacked.DexBackedDexFile
import com.android.tools.smali.dexlib2.iface.ClassDef
import com.android.tools.smali.dexlib2.iface.Method
import com.android.tools.smali.dexlib2.immutable.ImmutableClassDef
import com.android.tools.smali.dexlib2.immutable.ImmutableMethod
import com.android.tools.smali.dexlib2.writer.io.MemoryDataStore
import com.android.tools.smali.dexlib2.writer.pool.DexPool
import com.whatsappplus.patcher.core.patches.WhatsAppPatches
import org.json.JSONObject
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipFile

data class PatchDefaultsConfig(
    val provider: String = "google",
    val model: String = "",
    val apiKey: String = "",
    val baseUrl: String = "",
    val autoTranscribe: Boolean = true,
    val summarize: Boolean = false,
    val notifyTranscript: Boolean = true
) {
    fun toJson(): String = JSONObject().apply {
        put("provider", provider)
        if (model.isNotBlank()) put("model", model)
        if (apiKey.isNotBlank()) put("apiKey", apiKey)
        if (baseUrl.isNotBlank()) put("baseUrl", baseUrl)
        put("autoTranscribe", autoTranscribe)
        put("summarize", summarize)
        put("notifyTranscript", notifyTranscript)
    }.toString()
}

data class PatchOptions(
    val enabledPatchIds: Set<String> = WhatsAppPatches.all.filter { it.descriptor.defaultEnabled }.map { it.descriptor.id }.toSet(),
    val defaultsConfig: PatchDefaultsConfig? = null,
    val extensionDexBytes: ByteArray
)

data class PatchResult(
    val outputApk: File,
    val injectedDexName: String,
    val appliedMatches: List<PatchMatchRecord>,
    val modifiedDexFiles: Set<String>,
    val elapsedMs: Long
)

interface PatchProgressListener {
    fun onProgress(fraction: Float, message: String)
    fun onLog(message: String)
}

/**
 * Streaming, memory-safe ReVanced-style on-device bytecode patcher for WhatsApp APKs.
 * Processes ONE classesN.dex at a time so it fits comfortably inside Android's JVM heap.
 */
class WhatsAppPatcherEngine(
    private val allPatches: List<BytecodePatch> = WhatsAppPatches.all
) {
    private val dexNameRegex = Regex("^classes(\\d*)\\.dex$")

    fun patchApk(
        inputApk: File,
        outputApk: File,
        options: PatchOptions,
        signingCredentials: ApkSignerHelper.SigningCredentials,
        listener: PatchProgressListener? = null
    ): PatchResult {
        val start = System.currentTimeMillis()
        fun log(msg: String) = listener?.onLog(msg)
        fun progress(f: Float, msg: String) = listener?.onProgress(f, msg)

        val activePatches = allPatches.filter {
            it.descriptor.required || options.enabledPatchIds.contains(it.descriptor.id)
        }
        val bytecodePatches = activePatches.filter { it.descriptor.id != "transcript-notifications" }
        log("Active patches (${activePatches.size}): ${activePatches.joinToString { it.descriptor.id }}")

        val tempUnsigned = File(outputApk.parentFile ?: File("."), "${outputApk.name}.unsigned.apk")
        tempUnsigned.parentFile?.mkdirs()

        val appliedMatches = mutableListOf<PatchMatchRecord>()
        val modifiedDexFiles = mutableSetOf<String>()
        val updatedDexSha1 = mutableMapOf<String, String>()
        var injectedDexName = "classes2.dex"

        ZipFile(inputApk).use { zip ->
            val entries = zip.entries().toList()
            val maxDexIndex = entries.mapNotNull { e ->
                dexNameRegex.matchEntire(e.name)?.let { m ->
                    val numStr = m.groupValues[1]
                    if (numStr.isEmpty()) 1 else numStr.toInt()
                }
            }.maxOrNull() ?: 1

            val nextDexIndex = maxDexIndex + 1
            injectedDexName = "classes$nextDexIndex.dex"
            val canaryIndex = nextDexIndex - 1
            val canaryClassName = String.format("secondary.dex%02d.Canary", canaryIndex)
            log("Detected $maxDexIndex DEX files in APK; injecting extension as $injectedDexName ($canaryClassName)")

            var originalMetadataTxt: String? = null
            val totalEntries = entries.size.coerceAtLeast(1)

            AlignedApkZipWriter(tempUnsigned).use { writer ->
                entries.forEachIndexed { idx, entry ->
                    val name = entry.name
                    if (isSignatureEntry(name)) return@forEachIndexed
                    if (name == MetaDexMetadataUpdater.METADATA_PATH) {
                        originalMetadataTxt = zip.getInputStream(entry).readBytes().toString(Charsets.UTF_8)
                        return@forEachIndexed
                    }

                    if (idx % 250 == 0) {
                        progress(0.05f + 0.75f * (idx.toFloat() / totalEntries), "Processing entries ($idx/$totalEntries)...")
                    }

                    val rawBytes = zip.getInputStream(entry).readBytes()
                    val isStored = entry.method == ZipEntry.STORED

                    if (dexNameRegex.matches(name)) {
                        progress(0.05f + 0.75f * (idx.toFloat() / totalEntries), "Scanning $name...")
                        val (outDexBytes, matches) = processSingleDex(name, rawBytes, bytecodePatches, ::log)
                        if (matches.isNotEmpty()) {
                            appliedMatches.addAll(matches)
                            modifiedDexFiles.add(name)
                            updatedDexSha1[name] = MetaDexMetadataUpdater.sha1Hex(outDexBytes)
                            log("Patched $name (${matches.size} hook(s) injected)")
                        }
                        writer.writeEntry(name, outDexBytes, stored = isStored)
                    } else {
                        writer.writeEntry(name, rawBytes, stored = isStored)
                    }
                }

                // Inject extension.dex as classes{N+1}.dex
                progress(0.83f, "Injecting $injectedDexName...")
                writer.writeEntry(injectedDexName, options.extensionDexBytes, stored = false)
                val extSha1 = MetaDexMetadataUpdater.sha1Hex(options.extensionDexBytes)

                // Inject optional pre-filled defaults JSON
                val effectiveDefaults = options.defaultsConfig?.copy(
                    notifyTranscript = options.enabledPatchIds.contains("transcript-notifications")
                ) ?: PatchDefaultsConfig(
                    notifyTranscript = options.enabledPatchIds.contains("transcript-notifications")
                )
                writer.writeEntry("assets/whatsapp_plus_defaults.json", effectiveDefaults.toJson().toByteArray(Charsets.UTF_8), stored = false)

                // Update Meta DexStore metadata.txt if present
                if (originalMetadataTxt != null) {
                    progress(0.87f, "Updating Meta DexStore metadata.txt SHA-1 digests...")
                    val updatedMeta = MetaDexMetadataUpdater.updateMetadata(
                        originalContent = originalMetadataTxt!!,
                        updatedDexHashes = updatedDexSha1,
                        addedDexEntry = Triple(injectedDexName, extSha1, canaryClassName)
                    )
                    writer.writeEntry(
                        MetaDexMetadataUpdater.METADATA_PATH,
                        updatedMeta.toByteArray(Charsets.UTF_8),
                        stored = false
                    )
                    log("Updated ${MetaDexMetadataUpdater.METADATA_PATH} (${updatedDexSha1.size} modified + 1 added DEX)")
                }
            }
        }

        progress(0.92f, "Signing APK (v1/v2/v3)...")
        log("Signing ${outputApk.name} with apksig...")
        ApkSignerHelper.signApk(
            inputApk = tempUnsigned,
            outputApk = outputApk,
            credentials = signingCredentials,
            minSdkVersion = 23
        )
        tempUnsigned.delete()

        val elapsed = System.currentTimeMillis() - start
        progress(1.0f, "Done in ${elapsed / 1000.0}s")
        log("Patching completed in ${elapsed}ms. Total hooks injected: ${appliedMatches.size}")
        return PatchResult(
            outputApk = outputApk,
            injectedDexName = injectedDexName,
            appliedMatches = appliedMatches,
            modifiedDexFiles = modifiedDexFiles,
            elapsedMs = elapsed
        )
    }

    private fun processSingleDex(
        dexName: String,
        rawBytes: ByteArray,
        patches: List<BytecodePatch>,
        log: (String) -> Unit
    ): Pair<ByteArray, List<PatchMatchRecord>> {
        val dexFile = DexBackedDexFile.fromInputStream(Opcodes.forApi(35), rawBytes.inputStream())
        val matchedClasses = mutableMapOf<String, List<BytecodePatch>>()

        for (cls in dexFile.classes) {
            val matching = patches.filter { it.matchesClass(cls) }
            if (matching.isNotEmpty()) {
                matchedClasses[cls.type] = matching
            }
        }

        if (matchedClasses.isEmpty()) {
            return rawBytes to emptyList()
        }

        val matches = mutableListOf<PatchMatchRecord>()
        val dexPool = DexPool(dexFile.opcodes)

        for (cls in dexFile.classes) {
            val clsPatches = matchedClasses[cls.type]
            if (clsPatches == null) {
                dexPool.internClass(cls)
                continue
            }

            val rewrittenMethods = mutableListOf<Method>()
            for (method in cls.methods) {
                val impl = method.implementation
                val methodPatches = if (impl != null) clsPatches.filter { it.matchesMethod(cls, method) } else emptyList()
                if (methodPatches.isEmpty() || impl == null) {
                    rewrittenMethods.add(method)
                } else {
                    val mutableImpl = MutableMethodImplementation(impl)
                    for (p in methodPatches) {
                        p.apply(cls, method, mutableImpl)
                        matches.add(PatchMatchRecord(p.descriptor.id, dexName, cls.type, method.name))
                        log("  [${p.descriptor.id}] Hooked ${cls.type}->${method.name} in $dexName")
                    }
                    rewrittenMethods.add(
                        ImmutableMethod(
                            method.definingClass,
                            method.name,
                            method.parameters,
                            method.returnType,
                            method.accessFlags,
                            method.annotations,
                            method.hiddenApiRestrictions,
                            mutableImpl
                        )
                    )
                }
            }

            val rewrittenClass: ClassDef = ImmutableClassDef(
                cls.type,
                cls.accessFlags,
                cls.superclass,
                cls.interfaces,
                cls.sourceFile,
                cls.annotations,
                cls.fields,
                rewrittenMethods
            )
            dexPool.internClass(rewrittenClass)
        }

        val dataStore = MemoryDataStore()
        dexPool.writeTo(dataStore)
        return dataStore.data.copyOf(dataStore.size) to matches
    }

    private fun isSignatureEntry(name: String): Boolean {
        if (!name.startsWith("META-INF/")) return false
        val upper = name.uppercase()
        return upper == "META-INF/MANIFEST.MF" ||
            upper.endsWith(".SF") ||
            upper.endsWith(".RSA") ||
            upper.endsWith(".DSA") ||
            upper.endsWith(".EC")
    }
}
