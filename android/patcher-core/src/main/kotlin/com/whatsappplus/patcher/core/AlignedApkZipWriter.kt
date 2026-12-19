package com.whatsappplus.patcher.core

import java.io.BufferedOutputStream
import java.io.Closeable
import java.io.File
import java.io.FileOutputStream
import java.io.OutputStream
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/**
 * Writes ZIP entries with exact byte alignment for STORED entries:
 *   - 4096-byte alignment for uncompressed `.so` native libraries (required on Android API 23+/36)
 *   - 4-byte alignment for other STORED entries (`resources.arsc`, etc.)
 * This eliminates the need for an external `zipalign` native binary on Android devices.
 */
class AlignedApkZipWriter(outputFile: File) : Closeable {
    private class CountingOutputStream(private val delegate: OutputStream) : OutputStream() {
        var bytesWritten: Long = 0
            private set

        override fun write(b: Int) {
            delegate.write(b)
            bytesWritten++
        }

        override fun write(b: ByteArray, off: Int, len: Int) {
            delegate.write(b, off, len)
            bytesWritten += len
        }

        override fun flush() = delegate.flush()
        override fun close() = delegate.close()
    }

    private val counting = CountingOutputStream(BufferedOutputStream(FileOutputStream(outputFile), 65536))
    private val zos = ZipOutputStream(counting)

    fun writeEntry(name: String, data: ByteArray, stored: Boolean) {
        val entry = ZipEntry(name)
        if (stored) {
            entry.method = ZipEntry.STORED
            entry.size = data.size.toLong()
            entry.compressedSize = data.size.toLong()
            val crc = CRC32()
            crc.update(data)
            entry.crc = crc.value

            val alignment = if (name.endsWith(".so")) 4096 else 4
            // Local file header is 30 bytes + name bytes + extra bytes
            val nameLen = name.toByteArray(Charsets.UTF_8).size
            val dataStartWithoutExtra = counting.bytesWritten + 30L + nameLen
            val rem = (dataStartWithoutExtra % alignment).toInt()
            if (rem != 0) {
                val pad = alignment - rem
                entry.extra = ByteArray(pad)
            }
        } else {
            entry.method = ZipEntry.DEFLATED
        }
        zos.putNextEntry(entry)
        zos.write(data)
        zos.closeEntry()
    }

    override fun close() {
        zos.close()
    }
}
