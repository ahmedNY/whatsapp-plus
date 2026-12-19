package com.whatsappplus.patcher.core.patches

import com.android.tools.smali.dexlib2.builder.MutableMethodImplementation
import com.android.tools.smali.dexlib2.iface.ClassDef
import com.android.tools.smali.dexlib2.iface.Method
import com.whatsappplus.patcher.core.BytecodeHookUtils
import com.whatsappplus.patcher.core.BytecodePatch
import com.whatsappplus.patcher.core.PatchDescriptor

/**
 * Registry of all modular WhatsApp Plus bytecode patches grounded in static RE of WhatsApp.apk.
 */
object WhatsAppPatches {

    val bootstrapPatch: BytecodePatch = object : BytecodePatch {
        override val descriptor = PatchDescriptor(
            id = "core-bootstrap",
            name = "Core AI Runtime Bootstrap",
            description = "Initializes WhatsApp Plus AI runtime, local SQLite cache, and background voice-note watcher in AppShell.",
            defaultEnabled = true,
            required = true
        )

        override fun matchesClass(classDef: ClassDef): Boolean =
            classDef.type == "Lcom/whatsapp/AppShell;"

        override fun matchesMethod(classDef: ClassDef, method: Method): Boolean =
            method.name == "createAppShellDelegate"

        override fun apply(classDef: ClassDef, method: Method, impl: MutableMethodImplementation) {
            val p0 = BytecodeHookUtils.computeParamStartRegister(method, impl)
            impl.addInstruction(
                0,
                BytecodeHookUtils.invokeRuntimeStatic(
                    methodName = "onAppInit",
                    paramTypes = listOf("Ljava/lang/Object;"),
                    startRegister = p0,
                    registerCount = 1
                )
            )
        }
    }

    val settingsEntryPatch: BytecodePatch = object : BytecodePatch {
        override val descriptor = PatchDescriptor(
            id = "settings-entry",
            name = "In-App AI Settings Entry",
            description = "Adds a 'WhatsApp Plus AI' configuration card inside WhatsApp Settings and Voice Message Transcripts settings.",
            defaultEnabled = true
        )

        override fun matchesClass(classDef: ClassDef): Boolean =
            classDef.type == "Lcom/whatsapp/settings/ui/chats/SettingsTranscription;" ||
                classDef.type == "Lcom/whatsapp/settings/ui/SettingsFragment;"

        override fun matchesMethod(classDef: ClassDef, method: Method): Boolean {
            return when (classDef.type) {
                "Lcom/whatsapp/settings/ui/chats/SettingsTranscription;" ->
                    method.name == "onCreate" && method.parameterTypes == listOf("Landroid/os/Bundle;")
                "Lcom/whatsapp/settings/ui/SettingsFragment;" ->
                    method.name == "onViewCreated" && method.parameterTypes == listOf("Landroid/view/View;", "Landroid/os/Bundle;")
                else -> false
            }
        }

        override fun apply(classDef: ClassDef, method: Method, impl: MutableMethodImplementation) {
            val p0 = BytecodeHookUtils.computeParamStartRegister(method, impl)
            if (classDef.type == "Lcom/whatsapp/settings/ui/chats/SettingsTranscription;") {
                BytecodeHookUtils.insertBeforeReturnVoid(impl) {
                    BytecodeHookUtils.invokeRuntimeStatic(
                        methodName = "onSettingsActivityCreated",
                        paramTypes = listOf("Landroid/app/Activity;"),
                        startRegister = p0,
                        registerCount = 1
                    )
                }
            } else {
                // onViewCreated(View p1, Bundle p2) -> pass p1 (rootView)
                val p1 = p0 + 1
                BytecodeHookUtils.insertBeforeReturnVoid(impl) {
                    BytecodeHookUtils.invokeRuntimeStatic(
                        methodName = "onSettingsFragmentViewCreated",
                        paramTypes = listOf("Landroid/view/View;"),
                        startRegister = p1,
                        registerCount = 1
                    )
                }
            }
        }
    }

    val bubbleTranscriptPatch: BytecodePatch = object : BytecodePatch {
        override val descriptor = PatchDescriptor(
            id = "bubble-transcript-ui",
            name = "Inline Chat Bubble Transcripts",
            description = "Renders AI transcripts, summaries, and a manual 'Transcribe with AI' button directly inside voice-note chat bubbles.",
            defaultEnabled = true
        )

        override fun matchesClass(classDef: ClassDef): Boolean =
            classDef.type == "Lcom/whatsapp/conversation/ui/conversationrow/ConversationRowAudioPreview;" ||
                classDef.type == "Lcom/whatsapp/conversation/ui/conversationrow/audio/TranscriptionView;"

        override fun matchesMethod(classDef: ClassDef, method: Method): Boolean {
            return when (classDef.type) {
                "Lcom/whatsapp/conversation/ui/conversationrow/ConversationRowAudioPreview;" ->
                    method.name == "setDuration" && method.parameterTypes == listOf("Ljava/lang/String;")
                "Lcom/whatsapp/conversation/ui/conversationrow/audio/TranscriptionView;" ->
                    method.name == "<init>" && method.parameterTypes == listOf("Landroid/content/Context;", "Landroid/util/AttributeSet;")
                else -> false
            }
        }

        override fun apply(classDef: ClassDef, method: Method, impl: MutableMethodImplementation) {
            val p0 = BytecodeHookUtils.computeParamStartRegister(method, impl)
            if (classDef.type == "Lcom/whatsapp/conversation/ui/conversationrow/ConversationRowAudioPreview;") {
                // p0 = this (View), p1 = duration (String) -> contiguous 2-register range!
                BytecodeHookUtils.insertBeforeReturnVoid(impl) {
                    BytecodeHookUtils.invokeRuntimeStatic(
                        methodName = "onAudioPreviewBind",
                        paramTypes = listOf("Landroid/view/View;", "Ljava/lang/String;"),
                        startRegister = p0,
                        registerCount = 2
                    )
                }
            } else {
                // Constructor: hook right before return-void so `this` is fully initialized
                BytecodeHookUtils.insertBeforeReturnVoid(impl) {
                    BytecodeHookUtils.invokeRuntimeStatic(
                        methodName = "onTranscriptionViewCreated",
                        paramTypes = listOf("Landroid/view/View;"),
                        startRegister = p0,
                        registerCount = 1
                    )
                }
            }
        }
    }

    val nativeTranscriptionOverridePatch: BytecodePatch = object : BytecodePatch {
        override val descriptor = PatchDescriptor(
            id = "native-transcription-override",
            name = "Native Transcribe Button Override",
            description = "Hooks WhatsApp's built-in TranscriptionProcessorImpl so tapping WhatsApp's native Transcribe action triggers your AI provider.",
            defaultEnabled = true
        )

        override fun matchesClass(classDef: ClassDef): Boolean =
            classDef.type == "Lcom/whatsapp/voicetranscription/scheduler/TranscriptionProcessorImpl;"

        override fun matchesMethod(classDef: ClassDef, method: Method): Boolean =
            method.returnType == "V" &&
                method.parameterTypes.size == 1 &&
                method.name != "<init>" &&
                method.name != "<clinit>" &&
                method.implementation != null &&
                method.name.startsWith("A0")

        override fun apply(classDef: ClassDef, method: Method, impl: MutableMethodImplementation) {
            impl.addInstruction(
                0,
                BytecodeHookUtils.invokeRuntimeStatic(
                    methodName = "onNativeTranscriptionRequested",
                    paramTypes = emptyList(),
                    startRegister = 0,
                    registerCount = 0
                )
            )
        }
    }

    val transcriptNotificationsPatch: BytecodePatch = object : BytecodePatch {
        override val descriptor = PatchDescriptor(
            id = "transcript-notifications",
            name = "Transcript Notifications",
            description = "Enables expandable Android notifications with sender + transcript + optional summary for incoming voice notes.",
            defaultEnabled = true
        )

        // Controlled via runtime defaults JSON & SettingsStore; no extra fragile DEX hook needed
        override fun matchesClass(classDef: ClassDef): Boolean = false
        override fun matchesMethod(classDef: ClassDef, method: Method): Boolean = false
        override fun apply(classDef: ClassDef, method: Method, impl: MutableMethodImplementation) {}
    }

    val all: List<BytecodePatch> = listOf(
        bootstrapPatch,
        settingsEntryPatch,
        bubbleTranscriptPatch,
        nativeTranscriptionOverridePatch,
        transcriptNotificationsPatch
    )
}
