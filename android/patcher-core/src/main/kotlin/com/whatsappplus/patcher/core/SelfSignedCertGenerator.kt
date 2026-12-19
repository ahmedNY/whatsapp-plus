package com.whatsappplus.patcher.core

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.math.BigInteger
import java.security.KeyPair
import java.security.SecureRandom
import java.security.Signature
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * Pure ASN.1 DER self-signed X.509 v3 certificate generator (SHA256withRSA).
 * Works identically on Android (API 23+) and JVM 17 without sun.* or BouncyCastle dependencies.
 */
object SelfSignedCertGenerator {

    fun generateRsaSha256Cert(
        keyPair: KeyPair,
        commonName: String,
        validityDays: Long = 3650
    ): X509Certificate {
        val now = Date()
        val expiry = Date(now.time + validityDays * 86_400_000L)
        val serial = BigInteger(64, SecureRandom()).abs().max(BigInteger.ONE)

        // OID 1.2.840.113549.1.1.11 (sha256WithRSAEncryption)
        val sha256RsaAlgId = derSeq(
            derOid(intArrayOf(1, 2, 840, 113549, 1, 1, 11)),
            byteArrayOf(0x05, 0x00) // NULL
        )

        // CN=<commonName>
        val nameSeq = derSeq(
            derSet(
                derSeq(
                    derOid(intArrayOf(2, 5, 4, 3)), // commonName
                    derUtf8String(commonName)
                )
            )
        )

        val validity = derSeq(
            derGeneralizedTime(now),
            derGeneralizedTime(expiry)
        )

        // TBSCertificate
        val tbs = derSeq(
            derExplicitTag(0, derInteger(BigInteger.valueOf(2))), // v3 (2)
            derInteger(serial),
            sha256RsaAlgId,
            nameSeq, // issuer
            validity,
            nameSeq, // subject
            keyPair.public.encoded // SubjectPublicKeyInfo (already DER-encoded)
        )

        val sig = Signature.getInstance("SHA256withRSA")
        sig.initSign(keyPair.private)
        sig.update(tbs)
        val signatureBytes = sig.sign()

        val certDer = derSeq(
            tbs,
            sha256RsaAlgId,
            derBitString(signatureBytes)
        )

        val cf = CertificateFactory.getInstance("X.509")
        return cf.generateCertificate(ByteArrayInputStream(certDer)) as X509Certificate
    }

    private fun derLength(len: Int): ByteArray {
        if (len < 128) return byteArrayOf(len.toByte())
        val bytes = mutableListOf<Byte>()
        var v = len
        while (v > 0) {
            bytes.add(0, (v and 0xFF).toByte())
            v = v ushr 8
        }
        return byteArrayOf((0x80 or bytes.size).toByte()) + bytes.toByteArray()
    }

    private fun derTlv(tag: Int, content: ByteArray): ByteArray {
        val out = ByteArrayOutputStream()
        out.write(tag)
        out.write(derLength(content.size))
        out.write(content)
        return out.toByteArray()
    }

    private fun derSeq(vararg items: ByteArray): ByteArray {
        val out = ByteArrayOutputStream()
        for (item in items) out.write(item)
        return derTlv(0x30, out.toByteArray())
    }

    private fun derSet(vararg items: ByteArray): ByteArray {
        val out = ByteArrayOutputStream()
        for (item in items) out.write(item)
        return derTlv(0x31, out.toByteArray())
    }

    private fun derExplicitTag(tagNum: Int, content: ByteArray): ByteArray =
        derTlv(0xA0 or tagNum, content)

    private fun derInteger(v: BigInteger): ByteArray =
        derTlv(0x02, v.toByteArray())

    private fun derBitString(bytes: ByteArray): ByteArray {
        val content = ByteArray(bytes.size + 1)
        content[0] = 0x00 // 0 unused bits
        System.arraycopy(bytes, 0, content, 1, bytes.size)
        return derTlv(0x03, content)
    }

    private fun derUtf8String(s: String): ByteArray =
        derTlv(0x0C, s.toByteArray(Charsets.UTF_8))

    private fun derGeneralizedTime(date: Date): ByteArray {
        val fmt = SimpleDateFormat("yyyyMMddHHmmss'Z'", Locale.US)
        fmt.timeZone = TimeZone.getTimeZone("UTC")
        return derTlv(0x18, fmt.format(date).toByteArray(Charsets.US_ASCII))
    }

    private fun derOid(arc: IntArray): ByteArray {
        val out = ByteArrayOutputStream()
        out.write(arc[0] * 40 + arc[1])
        for (i in 2 until arc.size) {
            var v = arc[i]
            if (v == 0) {
                out.write(0)
            } else {
                val tmp = mutableListOf<Byte>()
                tmp.add((v and 0x7F).toByte())
                v = v ushr 7
                while (v > 0) {
                    tmp.add(0, ((v and 0x7F) or 0x80).toByte())
                    v = v ushr 7
                }
                for (b in tmp) out.write(b.toInt())
            }
        }
        return derTlv(0x06, out.toByteArray())
    }
}
