package com.whatsappplus.patcher.core

import com.android.tools.smali.dexlib2.iface.ClassDef
import com.android.tools.smali.dexlib2.iface.Method
import com.android.tools.smali.dexlib2.builder.MutableMethodImplementation

/**
 * Descriptor for a toggleable ReVanced-style bytecode patch.
 */
data class PatchDescriptor(
    val id: String,
    val name: String,
    val description: String,
    val defaultEnabled: Boolean = true,
    val required: Boolean = false
)

/**
 * Result of applying a single patch across an APK.
 */
data class PatchMatchRecord(
    val patchId: String,
    val dexName: String,
    val className: String,
    val methodName: String
)

/**
 * Bytecode patch interface matching target classes/methods by fingerprint and mutating instructions.
 */
interface BytecodePatch {
    val descriptor: PatchDescriptor

    /**
     * Fast pre-filter on class descriptor (e.g., "Lcom/whatsapp/AppShell;").
     */
    fun matchesClass(classDef: ClassDef): Boolean

    /**
     * Fingerprint check on a method inside a matched class.
     */
    fun matchesMethod(classDef: ClassDef, method: Method): Boolean

    /**
     * Mutates the method's bytecode implementation in place.
     */
    fun apply(classDef: ClassDef, method: Method, impl: MutableMethodImplementation)
}
