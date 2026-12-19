package com.whatsappplus.patcher.core

import org.junit.Test
import java.io.File
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class MetaDexMetadataUpdaterTest {
    @Test
    fun updatesExistingHashAndAppendsNewDex() {
        val original = """
            .root_relative
            classes2.dex aaaa1111 secondary.dex01.Canary
            classes3.dex bbbb2222 secondary.dex02.Canary
        """.trimIndent()

        val updated = MetaDexMetadataUpdater.updateMetadata(
            originalContent = original,
            updatedDexHashes = mapOf("classes2.dex" to "cccc3333"),
            addedDexEntry = Triple("classes4.dex", "dddd4444", "secondary.dex03.Canary")
        )

        val lines = updated.trim().lines()
        assertEquals(".root_relative", lines[0])
        assertEquals("classes2.dex cccc3333 secondary.dex01.Canary", lines[1])
        assertEquals("classes3.dex bbbb2222 secondary.dex02.Canary", lines[2])
        assertEquals("classes4.dex dddd4444 secondary.dex03.Canary", lines[3])
    }

    @Test
    fun createsValidLocalPkcs12Keystore() {
        val tmp = File.createTempFile("wp-test-ks", ".p12")
        tmp.delete()
        try {
            val creds = ApkSignerHelper.getOrCreateLocalKeystore(tmp)
            assertTrue(tmp.exists() && tmp.length() > 0)
            assertEquals(1, creds.certificates.size)
            assertTrue(creds.certificates[0].subjectX500Principal.name.contains("WhatsApp Plus Patcher"))
        } finally {
            tmp.delete()
        }
    }
}
