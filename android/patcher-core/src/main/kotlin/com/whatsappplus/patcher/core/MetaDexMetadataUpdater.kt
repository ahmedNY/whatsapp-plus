package com.whatsappplus.patcher.core

import java.security.MessageDigest

/**
 * Updates Meta's `assets/secondary-program-dex-jars/metadata.txt` SHA-1 hashes
 * whenever secondary DEX files (`classes2.dex` .. `classesN.dex`) are modified or appended.
 */
object MetaDexMetadataUpdater {
    const val METADATA_PATH = "assets/secondary-program-dex-jars/metadata.txt"

    fun sha1Hex(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-1").digest(bytes)
        val sb = StringBuilder(digest.size * 2)
        for (b in digest) {
            sb.append(String.format("%02x", b))
        }
        return sb.toString()
    }

    fun updateMetadata(
        originalContent: String,
        updatedDexHashes: Map<String, String>,
        addedDexEntry: Triple<String, String, String>? = null
    ): String {
        val lines = originalContent.lines().toMutableList()
        val seenDex = mutableSetOf<String>()
        val result = mutableListOf<String>()

        for (rawLine in lines) {
            val trimmed = rawLine.trim()
            if (trimmed.isEmpty()) continue
            if (trimmed.startsWith(".")) {
                result.add(trimmed)
                continue
            }
            val parts = trimmed.split(Regex("\\s+"))
            if (parts.size >= 3) {
                val dexName = parts[0]
                seenDex.add(dexName)
                val newHash = updatedDexHashes[dexName] ?: parts[1]
                result.add("$dexName $newHash ${parts[2]}")
            } else {
                result.add(trimmed)
            }
        }

        if (addedDexEntry != null && !seenDex.contains(addedDexEntry.first)) {
            result.add("${addedDexEntry.first} ${addedDexEntry.second} ${addedDexEntry.third}")
        }

        return result.joinToString("\n") + "\n"
    }
}
