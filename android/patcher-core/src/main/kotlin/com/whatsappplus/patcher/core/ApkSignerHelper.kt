package com.whatsappplus.patcher.core

import com.android.apksig.ApkSigner
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.math.BigInteger
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.cert.X509Certificate
import java.util.Date

/**
 * Signs patched APKs with v1 + v2 + v3 schemes using official Android `apksig`.
 * Supports loading an existing PKCS12/JKS/BKS keystore, or using a caller-supplied PrivateKey + X509Certificate.
 */
object ApkSignerHelper {

    data class SigningCredentials(
        val privateKey: PrivateKey,
        val certificates: List<X509Certificate>,
        val keyName: String = "whatsapp-plus"
    )

    fun signApk(
        inputApk: File,
        outputApk: File,
        credentials: SigningCredentials,
        minSdkVersion: Int = 23
    ) {
        val signerConfig = ApkSigner.SignerConfig.Builder(
            credentials.keyName,
            credentials.privateKey,
            credentials.certificates
        ).build()

        val signer = ApkSigner.Builder(listOf(signerConfig))
            .setInputApk(inputApk)
            .setOutputApk(outputApk)
            .setV1SigningEnabled(true)
            .setV2SigningEnabled(true)
            .setV3SigningEnabled(true)
            .setMinSdkVersion(minSdkVersion)
            .build()

        signer.sign()
    }

    fun loadKeystore(
        keystoreFile: File,
        storePassword: String,
        alias: String,
        keyPassword: String = storePassword,
        storeType: String = "PKCS12"
    ): SigningCredentials {
        val ks = KeyStore.getInstance(storeType)
        FileInputStream(keystoreFile).use { fis ->
            ks.load(fis, storePassword.toCharArray())
        }
        val key = ks.getKey(alias, keyPassword.toCharArray()) as PrivateKey
        val chain = ks.getCertificateChain(alias).map { it as X509Certificate }
        return SigningCredentials(key, chain, alias)
    }

    /**
     * Generates a local RSA-2048 PKCS12 keystore using `keytool` on JVM desktop if available,
     * or falls back to a self-contained DER X.509 v3 certificate generator that works on Android (no sun.* APIs!).
     */
    fun getOrCreateLocalKeystore(
        keystoreFile: File,
        storePassword: String = "whatsappplus",
        alias: String = "whatsappplus"
    ): SigningCredentials {
        if (keystoreFile.exists() && keystoreFile.length() > 0) {
            return loadKeystore(keystoreFile, storePassword, alias)
        }
        keystoreFile.parentFile?.mkdirs()

        val kpg = KeyPairGenerator.getInstance("RSA")
        kpg.initialize(2048)
        val kp = kpg.generateKeyPair()
        val cert = SelfSignedCertGenerator.generateRsaSha256Cert(
            keyPair = kp,
            commonName = "WhatsApp Plus Patcher",
            validityDays = 3650
        )

        val ks = KeyStore.getInstance("PKCS12")
        ks.load(null, storePassword.toCharArray())
        ks.setKeyEntry(alias, kp.private, storePassword.toCharArray(), arrayOf(cert))
        FileOutputStream(keystoreFile).use { fos ->
            ks.store(fos, storePassword.toCharArray())
        }
        return SigningCredentials(kp.private, listOf(cert), alias)
    }
}
