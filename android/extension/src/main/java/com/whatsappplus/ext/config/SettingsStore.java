package com.whatsappplus.ext.config;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;

/**
 * Persists WhatsApp Plus AI settings & API keys inside WhatsApp's private SharedPreferences.
 * Seeds initial defaults from assets/whatsapp_plus_defaults.json if bundled by the Patcher.
 */
public final class SettingsStore {
    private static final String TAG = "WhatsAppPlus";
    private static final String PREFS_NAME = "whatsapp_plus_prefs";
    private static final String KEY_SEEDED = "_defaults_seeded";

    public static final String KEY_ENABLED = "service_enabled";
    public static final String KEY_AUTO_TRANSCRIBE = "auto_transcribe";
    public static final String KEY_SUMMARIZE = "summarize";
    public static final String KEY_NOTIFY_TRANSCRIPT = "notify_transcript";
    public static final String KEY_SUPPRESS_VOICE_NOTIF = "suppress_voice_notif";
    public static final String KEY_PROVIDER = "provider";
    public static final String KEY_MODEL = "model";
    public static final String KEY_SUMMARY_PROVIDER = "summary_provider";
    public static final String KEY_SUMMARY_MODEL = "summary_model";
    public static final String KEY_BASE_URL = "adv_base_url";
    public static final String KEY_CUSTOM_MODEL = "adv_custom_model";
    public static final String KEY_CUSTOM_SUMMARY_MODEL = "adv_custom_summary_model";
    public static final String KEY_AUDIO_MODE = "adv_audio_mode";
    public static final String KEY_HEADERS_JSON = "adv_headers_json";
    public static final String KEY_ORGANIZATION = "adv_organization";

    private final SharedPreferences prefs;

    public SettingsStore(Context context) {
        this.prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        seedDefaultsIfPresent(context.getApplicationContext());
    }

    private void seedDefaultsIfPresent(Context ctx) {
        if (prefs.getBoolean(KEY_SEEDED, false)) return;
        SharedPreferences.Editor editor = prefs.edit();
        try (InputStream is = ctx.getAssets().open("whatsapp_plus_defaults.json");
             BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = br.readLine()) != null) sb.append(line);
            JSONObject obj = new JSONObject(sb.toString());
            if (obj.has("provider")) editor.putString(KEY_PROVIDER, obj.optString("provider", "google"));
            if (obj.has("model")) editor.putString(KEY_MODEL, obj.optString("model", ""));
            if (obj.has("apiKey")) {
                String p = obj.optString("provider", "google");
                String key = obj.optString("apiKey", "").trim();
                if (!key.isEmpty()) editor.putString(apiKeyPref(p), key);
            }
            if (obj.has("baseUrl")) editor.putString(KEY_BASE_URL, obj.optString("baseUrl", ""));
            if (obj.has("autoTranscribe")) editor.putBoolean(KEY_AUTO_TRANSCRIBE, obj.optBoolean("autoTranscribe", true));
            if (obj.has("summarize")) editor.putBoolean(KEY_SUMMARIZE, obj.optBoolean("summarize", false));
            if (obj.has("notifyTranscript")) editor.putBoolean(KEY_NOTIFY_TRANSCRIPT, obj.optBoolean("notifyTranscript", true));
        } catch (Throwable ignored) {
            // Optional file — absent when user did not pre-fill defaults in Patcher.
        }
        editor.putBoolean(KEY_SEEDED, true).apply();
    }

    private static String apiKeyPref(String providerId) {
        return "api_key_" + (providerId == null ? "google" : providerId);
    }

    public boolean isServiceEnabled() { return prefs.getBoolean(KEY_ENABLED, true); }
    public void setServiceEnabled(boolean v) { prefs.edit().putBoolean(KEY_ENABLED, v).apply(); }

    public boolean isAutoTranscribe() { return prefs.getBoolean(KEY_AUTO_TRANSCRIBE, true); }
    public void setAutoTranscribe(boolean v) { prefs.edit().putBoolean(KEY_AUTO_TRANSCRIBE, v).apply(); }

    public boolean isSummarize() { return prefs.getBoolean(KEY_SUMMARIZE, false); }
    public void setSummarize(boolean v) { prefs.edit().putBoolean(KEY_SUMMARIZE, v).apply(); }

    public boolean isNotifyTranscript() { return prefs.getBoolean(KEY_NOTIFY_TRANSCRIPT, true); }
    public void setNotifyTranscript(boolean v) { prefs.edit().putBoolean(KEY_NOTIFY_TRANSCRIPT, v).apply(); }

    public boolean isSuppressVoiceNotif() { return prefs.getBoolean(KEY_SUPPRESS_VOICE_NOTIF, false); }
    public void setSuppressVoiceNotif(boolean v) { prefs.edit().putBoolean(KEY_SUPPRESS_VOICE_NOTIF, v).apply(); }

    public String getProvider() { return prefs.getString(KEY_PROVIDER, "google"); }
    public void setProvider(String v) { prefs.edit().putString(KEY_PROVIDER, v).apply(); }

    public String getModel() {
        String custom = getCustomModel();
        if (!custom.isEmpty()) return custom;
        String stored = prefs.getString(KEY_MODEL, "");
        if (stored != null && !stored.isEmpty()) return stored;
        return AiProviders.get(getProvider()).defaultModel;
    }
    public void setModel(String v) { prefs.edit().putString(KEY_MODEL, v).apply(); }

    public String getSummaryProvider() { return prefs.getString(KEY_SUMMARY_PROVIDER, "same"); }
    public void setSummaryProvider(String v) { prefs.edit().putString(KEY_SUMMARY_PROVIDER, v).apply(); }

    public String getEffectiveSummaryProvider() {
        String sp = getSummaryProvider();
        return "same".equals(sp) ? getProvider() : sp;
    }

    public String getSummaryModel() {
        String custom = getCustomSummaryModel();
        if (!custom.isEmpty()) return custom;
        String stored = prefs.getString(KEY_SUMMARY_MODEL, "");
        if (stored != null && !stored.isEmpty()) return stored;
        return AiProviders.get(getEffectiveSummaryProvider()).defaultSummaryModel;
    }
    public void setSummaryModel(String v) { prefs.edit().putString(KEY_SUMMARY_MODEL, v).apply(); }

    public String getApiKey(String providerId) {
        String val = prefs.getString(apiKeyPref(providerId), "");
        return val == null ? "" : val.trim();
    }
    public void setApiKey(String providerId, String key) {
        prefs.edit().putString(apiKeyPref(providerId), key == null ? "" : key.trim()).apply();
    }

    public String getBaseUrl() { return safeStr(KEY_BASE_URL); }
    public void setBaseUrl(String v) { prefs.edit().putString(KEY_BASE_URL, v == null ? "" : v.trim()).apply(); }

    public String getCustomModel() { return safeStr(KEY_CUSTOM_MODEL); }
    public void setCustomModel(String v) { prefs.edit().putString(KEY_CUSTOM_MODEL, v == null ? "" : v.trim()).apply(); }

    public String getCustomSummaryModel() { return safeStr(KEY_CUSTOM_SUMMARY_MODEL); }
    public void setCustomSummaryModel(String v) { prefs.edit().putString(KEY_CUSTOM_SUMMARY_MODEL, v == null ? "" : v.trim()).apply(); }

    public String getAudioMode() {
        String m = prefs.getString(KEY_AUDIO_MODE, AiProviders.MODE_AUTO);
        return (m == null || m.isEmpty()) ? AiProviders.MODE_AUTO : m;
    }
    public void setAudioMode(String v) { prefs.edit().putString(KEY_AUDIO_MODE, v).apply(); }

    public String getHeadersJson() { return safeStr(KEY_HEADERS_JSON); }
    public void setHeadersJson(String v) { prefs.edit().putString(KEY_HEADERS_JSON, v == null ? "" : v.trim()).apply(); }

    public String getOrganization() { return safeStr(KEY_ORGANIZATION); }
    public void setOrganization(String v) { prefs.edit().putString(KEY_ORGANIZATION, v == null ? "" : v.trim()).apply(); }

    private String safeStr(String k) {
        String s = prefs.getString(k, "");
        return s == null ? "" : s.trim();
    }
}
