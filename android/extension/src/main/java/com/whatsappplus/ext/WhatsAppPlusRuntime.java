package com.whatsappplus.ext;

import android.app.Activity;
import android.app.Application;
import android.os.Bundle;
import android.util.Log;
import android.view.View;

import com.whatsappplus.ext.ai.AiHttpClient;
import com.whatsappplus.ext.cache.TranscriptCacheDb;
import com.whatsappplus.ext.config.SettingsStore;
import com.whatsappplus.ext.notify.TranscriptNotifier;
import com.whatsappplus.ext.ui.BubbleTranscriptController;
import com.whatsappplus.ext.ui.SettingsDialog;
import com.whatsappplus.ext.watcher.VoiceNoteWatcher;

import java.io.File;
import java.util.List;

/**
 * Central runtime & static bytecode hook entry points invoked by patched WhatsApp DEX methods.
 * All public static methods are designed with simple signatures so dexlib2 bytecode trampolines
 * require minimal register allocation and never throw unhandled exceptions into WhatsApp.
 */
public final class WhatsAppPlusRuntime {
    private static final String TAG = "WhatsAppPlus";

    private static volatile boolean initialized = false;
    private static SettingsStore settings;
    private static TranscriptCacheDb cache;
    private static TranscriptNotifier notifier;
    private static VoiceNoteWatcher watcher;

    public static SettingsStore getSettings() { return settings; }
    public static TranscriptCacheDb getCache() { return cache; }
    public static VoiceNoteWatcher getWatcher() { return watcher; }

    /**
     * Hooked from com.whatsapp.AppShell.createAppShellDelegate(...)
     */
    public static synchronized void onAppInit(Object appLike) {
        if (initialized) return;
        try {
            if (!(appLike instanceof Application)) return;
            Application app = (Application) appLike;
            settings = new SettingsStore(app);
            cache = new TranscriptCacheDb(app);
            notifier = new TranscriptNotifier(app);
            AiHttpClient aiClient = new AiHttpClient(settings);
            watcher = new VoiceNoteWatcher(app, settings, aiClient, cache, notifier);
            watcher.start();

            app.registerActivityLifecycleCallbacks(new Application.ActivityLifecycleCallbacks() {
                @Override
                public void onActivityCreated(Activity activity, Bundle savedInstanceState) {
                    String name = activity.getClass().getName();
                    if (name.contains("SettingsTranscription")) {
                        SettingsDialog.injectSettingsBanner(activity);
                    }
                }
                @Override public void onActivityStarted(Activity activity) {}
                @Override public void onActivityResumed(Activity activity) {}
                @Override public void onActivityPaused(Activity activity) {}
                @Override public void onActivityStopped(Activity activity) {}
                @Override public void onActivitySaveInstanceState(Activity activity, Bundle outState) {}
                @Override public void onActivityDestroyed(Activity activity) {}
            });

            initialized = true;
            Log.i(TAG, "WhatsApp Plus embedded AI runtime initialized (provider=" + settings.getProvider() + ")");
        } catch (Throwable t) {
            Log.e(TAG, "Failed to initialize WhatsAppPlusRuntime", t);
        }
    }

    /**
     * Hooked from com.whatsapp.settings.ui.chats.SettingsTranscription.onCreate(Bundle)
     */
    public static void onSettingsActivityCreated(Activity activity) {
        try {
            SettingsDialog.injectSettingsBanner(activity);
        } catch (Throwable ignored) {
        }
    }

    /**
     * Hooked from com.whatsapp.settings.ui.SettingsFragment.onViewCreated(View, Bundle)
     */
    public static void onSettingsFragmentViewCreated(View rootView) {
        try {
            if (rootView != null) {
                SettingsDialog.injectIntoViewHierarchy(rootView.getContext(), rootView);
            }
        } catch (Throwable ignored) {
        }
    }

    /**
     * Hooked from com.whatsapp.conversation.ui.conversationrow.ConversationRowAudioPreview.setDuration(String)
     */
    public static void onAudioPreviewBind(View audioPreview, String duration) {
        try {
            BubbleTranscriptController.attachToBubble(audioPreview, duration);
        } catch (Throwable ignored) {
        }
    }

    /**
     * Hooked from com.whatsapp.conversation.ui.conversationrow.audio.TranscriptionView constructor
     */
    public static void onTranscriptionViewCreated(View transcriptionView) {
        try {
            BubbleTranscriptController.attachToBubble(transcriptionView, null);
        } catch (Throwable ignored) {
        }
    }

    /**
     * Hooked from com.whatsapp.voicetranscription.scheduler.TranscriptionProcessorImpl
     */
    public static void onNativeTranscriptionRequested() {
        try {
            if (watcher == null || settings == null || !settings.isServiceEnabled()) return;
            List<File> recent = watcher.listRecentVoiceNotes(1);
            if (!recent.isEmpty()) {
                watcher.transcribeFileAsync(recent.get(0), true, null);
            }
        } catch (Throwable ignored) {
        }
    }

    private WhatsAppPlusRuntime() {}
}
