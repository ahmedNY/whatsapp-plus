package com.whatsappplus.patcher.core

import com.android.tools.smali.dexlib2.AccessFlags
import com.android.tools.smali.dexlib2.Opcode
import com.android.tools.smali.dexlib2.builder.BuilderInstruction
import com.android.tools.smali.dexlib2.builder.MutableMethodImplementation
import com.android.tools.smali.dexlib2.builder.instruction.BuilderInstruction35c
import com.android.tools.smali.dexlib2.builder.instruction.BuilderInstruction3rc
import com.android.tools.smali.dexlib2.iface.Method
import com.android.tools.smali.dexlib2.immutable.reference.ImmutableMethodReference

/**
 * Helpers for constructing ART-verifier-safe Dalvik bytecode hooks.
 */
object BytecodeHookUtils {
    const val RUNTIME_CLASS = "Lcom/whatsappplus/ext/WhatsAppPlusRuntime;"

    /**
     * Computes the register index of parameter 0 (`this` for instance methods).
     */
    fun computeParamStartRegister(method: Method, impl: MutableMethodImplementation): Int {
        var paramWords = if (AccessFlags.STATIC.isSet(method.accessFlags)) 0 else 1
        for (p in method.parameterTypes) {
            paramWords += if (p == "J" || p == "D") 2 else 1
        }
        return impl.registerCount - paramWords
    }

    /**
     * Creates an `invoke-static/range` (or `invoke-static` for 0 args) calling a static method on WhatsAppPlusRuntime.
     * Using `/range` avoids the 4-bit register limit (v0..v15) on methods with high register counts.
     */
    fun invokeRuntimeStatic(
        methodName: String,
        paramTypes: List<String>,
        returnType: String = "V",
        startRegister: Int = 0,
        registerCount: Int = 0
    ): BuilderInstruction {
        val ref = ImmutableMethodReference(RUNTIME_CLASS, methodName, paramTypes, returnType)
        return if (registerCount == 0) {
            BuilderInstruction35c(Opcode.INVOKE_STATIC, 0, 0, 0, 0, 0, 0, ref)
        } else {
            BuilderInstruction3rc(Opcode.INVOKE_STATIC_RANGE, startRegister, registerCount, ref)
        }
    }

    /**
     * Inserts an instruction right before every `return-void` in a method (safe for constructors after super.<init>).
     */
    fun insertBeforeReturnVoid(impl: MutableMethodImplementation, instructionFactory: () -> BuilderInstruction) {
        val returnIndices = mutableListOf<Int>()
        impl.instructions.forEachIndexed { idx, inst ->
            if (inst.opcode == Opcode.RETURN_VOID) {
                returnIndices.add(idx)
            }
        }
        // Insert in reverse index order so earlier indices remain valid
        for (idx in returnIndices.asReversed()) {
            impl.addInstruction(idx, instructionFactory())
        }
    }
}
