package com.whatsappplus.ext.ai;

import android.util.Base64;

import com.whatsappplus.ext.config.AiProviders;
import com.whatsappplus.ext.config.SettingsStore;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.UUID;

/**
 * Lightweight zero-dependency HTTP AI client embedded directly inside WhatsApp.
 * Supports all 9 providers via 3 native REST protocols:
 *   1. Google Gemini REST API
 *   2. OpenAI-Compatible REST API (OpenAI, Groq, DeepSeek, Mistral, xAI, OpenRouter, Custom)
 *   3. Anthropic Messages REST API
 */
public final class AiHttpClient {

    public static final class TranscriptionResult {
        public final String transcript;
        public final String summary;
        public final String provider;
        public final String model;

        public TranscriptionResult(String transcript, String summary, String provider, String model) {
            this.transcript = transcript;
            this.summary = summary;
            this.provider = provider;
            this.model = model;
        }
    }

    private static final int CONNECT_TIMEOUT_MS = 20_000;
    private static final int READ_TIMEOUT_MS = 90_000;

    private static final String TRANSCRIBE_PROMPT =
            "Transcribe this WhatsApp voice note accurately in its original spoken language. " +
            "Return only the clean transcript text without extra commentary, timestamps, or prefixes.";

    private static final String SUMMARY_PROMPT_PREFIX =
            "Summarize this voice note transcript in 1-2 concise bullet points in the same language as the transcript:\n\n";

    private final SettingsStore settings;

    public AiHttpClient(SettingsStore settings) {
        this.settings = settings;
    }

    public TranscriptionResult transcribeAndMaybeSummarize(File audioFile) throws Exception {
        if (audioFile == null || !audioFile.exists() || audioFile.length() == 0) {
            throw new IOException("Audio file missing or empty");
        }
        byte[] audioBytes = readFileBytes(audioFile);
        String mimeType = guessMimeType(audioFile.getName());
        String providerId = settings.getProvider();
        String model = settings.getModel();
        String apiKey = settings.getApiKey(providerId);

        if (apiKey.isEmpty() && !"openai-compatible".equals(providerId)) {
            throw new IllegalStateException("No API key configured for " + AiProviders.get(providerId).label);
        }

        String transcript;
        if ("google".equals(providerId)) {
            transcript = transcribeWithGemini(apiKey, model, audioBytes, mimeType);
        } else if ("anthropic".equals(providerId)) {
            throw new IllegalStateException("Anthropic Claude does not support direct audio transcription. Choose Gemini, OpenAI, or Groq for audio, and Claude for Summary.");
        } else {
            AiProviders.ProviderDef def = AiProviders.get(providerId);
            String baseUrl = resolveBaseUrl(providerId, def);
            String mode = settings.getAudioMode();
            if (AiProviders.MODE_AUTO.equals(mode)) {
                mode = def.audioMode;
            }
            if (AiProviders.MODE_WHISPER.equals(mode)) {
                transcript = transcribeWithOpenAiWhisper(baseUrl, apiKey, model, audioFile.getName(), audioBytes, mimeType);
            } else {
                transcript = transcribeWithOpenAiMultimodal(baseUrl, apiKey, model, audioBytes, mimeType);
            }
        }

        transcript = transcript == null ? "" : transcript.trim();
        String summary = null;
        if (settings.isSummarize() && !transcript.isEmpty()) {
            try {
                summary = summarizeText(transcript);
            } catch (Throwable ignored) {
                // Keep transcript even if optional summary fails
            }
        }
        return new TranscriptionResult(transcript, summary, providerId, model);
    }

    public String summarizeText(String transcript) throws Exception {
        String providerId = settings.getEffectiveSummaryProvider();
        String model = settings.getSummaryModel();
        String apiKey = settings.getApiKey(providerId);
        if (apiKey.isEmpty() && !"openai-compatible".equals(providerId)) {
            throw new IllegalStateException("No API key configured for summary provider " + providerId);
        }

        String prompt = SUMMARY_PROMPT_PREFIX + transcript;
        if ("google".equals(providerId)) {
            return generateTextWithGemini(apiKey, model, prompt);
        } else if ("anthropic".equals(providerId)) {
            return generateTextWithAnthropic(apiKey, model, prompt);
        } else {
            AiProviders.ProviderDef def = AiProviders.get(providerId);
            String baseUrl = resolveBaseUrl(providerId, def);
            return generateTextWithOpenAiChat(baseUrl, apiKey, model, prompt);
        }
    }

    public String testConnection() throws Exception {
        String providerId = settings.getProvider();
        String model = settings.getSummaryModel();
        String apiKey = settings.getApiKey(providerId);
        if (apiKey.isEmpty() && !"openai-compatible".equals(providerId)) {
            throw new IllegalStateException("Please enter an API key for " + AiProviders.get(providerId).label);
        }
        if ("google".equals(providerId)) {
            return generateTextWithGemini(apiKey, model, "Reply with OK");
        } else if ("anthropic".equals(providerId)) {
            return generateTextWithAnthropic(apiKey, model, "Reply with OK");
        } else {
            AiProviders.ProviderDef def = AiProviders.get(providerId);
            String baseUrl = resolveBaseUrl(providerId, def);
            return generateTextWithOpenAiChat(baseUrl, apiKey, model, "Reply with OK");
        }
    }

    private String resolveBaseUrl(String providerId, AiProviders.ProviderDef def) {
        String custom = settings.getBaseUrl();
        if (!custom.isEmpty() && ("openai-compatible".equals(providerId) || custom.startsWith("http"))) {
            return stripTrailingSlash(custom);
        }
        if (def.defaultBaseUrl == null || def.defaultBaseUrl.isEmpty()) {
            throw new IllegalStateException("Base URL is required for " + def.label);
        }
        return stripTrailingSlash(def.defaultBaseUrl);
    }

    private String transcribeWithGemini(String apiKey, String model, byte[] audioBytes, String mimeType) throws Exception {
        String url = "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent?key=" + apiKey;
        String b64 = Base64.encodeToString(audioBytes, Base64.NO_WRAP);

        JSONObject inlineData = new JSONObject()
                .put("mime_type", mimeType)
                .put("data", b64);
        JSONArray parts = new JSONArray()
                .put(new JSONObject().put("text", TRANSCRIBE_PROMPT))
                .put(new JSONObject().put("inline_data", inlineData));
        JSONObject body = new JSONObject()
                .put("contents", new JSONArray().put(new JSONObject().put("parts", parts)));

        String resp = postJson(url, body.toString(), null, null);
        return extractGeminiText(resp);
    }

    private String generateTextWithGemini(String apiKey, String model, String prompt) throws Exception {
        String url = "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent?key=" + apiKey;
        JSONArray parts = new JSONArray().put(new JSONObject().put("text", prompt));
        JSONObject body = new JSONObject()
                .put("contents", new JSONArray().put(new JSONObject().put("parts", parts)));
        String resp = postJson(url, body.toString(), null, null);
        return extractGeminiText(resp);
    }

    private static String extractGeminiText(String respJson) throws Exception {
        JSONObject root = new JSONObject(respJson);
        JSONArray candidates = root.optJSONArray("candidates");
        if (candidates == null || candidates.length() == 0) {
            throw new IOException("Empty Gemini response");
        }
        JSONObject content = candidates.getJSONObject(0).optJSONObject("content");
        JSONArray parts = content != null ? content.optJSONArray("parts") : null;
        if (parts == null || parts.length() == 0) {
            throw new IOException("No text parts in Gemini response");
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < parts.length(); i++) {
            String t = parts.getJSONObject(i).optString("text", "");
            if (!t.isEmpty()) sb.append(t);
        }
        return sb.toString().trim();
    }

    private String transcribeWithOpenAiWhisper(
            String baseUrl, String apiKey, String model,
            String fileName, byte[] audioBytes, String mimeType) throws Exception {
        String boundary = "----WhatsAppPlus" + UUID.randomUUID().toString().replace("-", "");
        URL url = new URL(baseUrl + "/audio/transcriptions");
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setRequestMethod("POST");
        conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
        conn.setReadTimeout(READ_TIMEOUT_MS);
        conn.setDoOutput(true);
        conn.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);
        if (!apiKey.isEmpty()) {
            conn.setRequestProperty("Authorization", "Bearer " + apiKey);
        }
        applyAdvancedHeaders(conn);

        try (OutputStream os = conn.getOutputStream()) {
            writeFormField(os, boundary, "model", model);
            writeFormField(os, boundary, "response_format", "json");
            writeFilePart(os, boundary, "file", fileName.endsWith(".opus") ? "voice.ogg" : fileName, mimeType, audioBytes);
            os.write(("--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
        }

        String resp = readResponse(conn);
        JSONObject obj = new JSONObject(resp);
        return obj.optString("text", "").trim();
    }

    private String transcribeWithOpenAiMultimodal(
            String baseUrl, String apiKey, String model,
            byte[] audioBytes, String mimeType) throws Exception {
        String b64 = Base64.encodeToString(audioBytes, Base64.NO_WRAP);
        String format = mimeType.contains("mp3") ? "mp3" : (mimeType.contains("wav") ? "wav" : "ogg");

        JSONArray content = new JSONArray()
                .put(new JSONObject().put("type", "text").put("text", TRANSCRIBE_PROMPT))
                .put(new JSONObject()
                        .put("type", "input_audio")
                        .put("input_audio", new JSONObject().put("data", b64).put("format", format)));

        JSONObject body = new JSONObject()
                .put("model", model)
                .put("messages", new JSONArray().put(new JSONObject().put("role", "user").put("content", content)));

        String resp = postJson(baseUrl + "/chat/completions", body.toString(),
                apiKey.isEmpty() ? null : "Bearer " + apiKey, null);
        return extractOpenAiChatText(resp);
    }

    private String generateTextWithOpenAiChat(String baseUrl, String apiKey, String model, String prompt) throws Exception {
        JSONObject body = new JSONObject()
                .put("model", model)
                .put("messages", new JSONArray().put(new JSONObject().put("role", "user").put("content", prompt)));
        String resp = postJson(baseUrl + "/chat/completions", body.toString(),
                apiKey.isEmpty() ? null : "Bearer " + apiKey, null);
        return extractOpenAiChatText(resp);
    }

    private static String extractOpenAiChatText(String respJson) throws Exception {
        JSONObject root = new JSONObject(respJson);
        JSONArray choices = root.optJSONArray("choices");
        if (choices == null || choices.length() == 0) {
            throw new IOException("Empty chat completions response");
        }
        JSONObject msg = choices.getJSONObject(0).optJSONObject("message");
        return msg != null ? msg.optString("content", "").trim() : "";
    }

    private String generateTextWithAnthropic(String apiKey, String model, String prompt) throws Exception {
        JSONObject body = new JSONObject()
                .put("model", model)
                .put("max_tokens", 512)
                .put("messages", new JSONArray().put(new JSONObject().put("role", "user").put("content", prompt)));
        String resp = postJson("https://api.anthropic.com/v1/messages", body.toString(), null, apiKey);
        JSONObject root = new JSONObject(resp);
        JSONArray content = root.optJSONArray("content");
        if (content == null || content.length() == 0) throw new IOException("Empty Anthropic response");
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < content.length(); i++) {
            JSONObject block = content.getJSONObject(i);
            if ("text".equals(block.optString("type"))) {
                sb.append(block.optString("text", ""));
            }
        }
        return sb.toString().trim();
    }

    private String postJson(String urlStr, String jsonBody, String bearerAuth, String anthropicKey) throws Exception {
        URL url = new URL(urlStr);
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setRequestMethod("POST");
        conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
        conn.setReadTimeout(READ_TIMEOUT_MS);
        conn.setDoOutput(true);
        conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
        if (bearerAuth != null) {
            conn.setRequestProperty("Authorization", bearerAuth);
        }
        if (anthropicKey != null) {
            conn.setRequestProperty("x-api-key", anthropicKey);
            conn.setRequestProperty("anthropic-version", "2023-06-01");
        }
        applyAdvancedHeaders(conn);

        byte[] payload = jsonBody.getBytes(StandardCharsets.UTF_8);
        try (OutputStream os = conn.getOutputStream()) {
            os.write(payload);
        }
        return readResponse(conn);
    }

    private void applyAdvancedHeaders(HttpURLConnection conn) {
        String org = settings.getOrganization();
        if (!org.isEmpty()) {
            conn.setRequestProperty("OpenAI-Organization", org);
        }
        String headersJson = settings.getHeadersJson();
        if (!headersJson.isEmpty()) {
            try {
                JSONObject obj = new JSONObject(headersJson);
                Iterator<String> keys = obj.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    String v = obj.optString(k, "");
                    if (!k.isEmpty() && !v.isEmpty()) {
                        conn.setRequestProperty(k, v);
                    }
                }
            } catch (Throwable ignored) {
            }
        }
    }

    private static String readResponse(HttpURLConnection conn) throws IOException {
        int code = conn.getResponseCode();
        InputStream stream = (code >= 200 && code < 300) ? conn.getInputStream() : conn.getErrorStream();
        String body = stream == null ? "" : new String(readStream(stream), StandardCharsets.UTF_8);
        if (code < 200 || code >= 300) {
            throw new IOException("HTTP " + code + ": " + (body.length() > 300 ? body.substring(0, 300) : body));
        }
        return body;
    }

    private static void writeFormField(OutputStream os, String boundary, String name, String value) throws IOException {
        String part = "--" + boundary + "\r\n" +
                "Content-Disposition: form-data; name=\"" + name + "\"\r\n\r\n" +
                value + "\r\n";
        os.write(part.getBytes(StandardCharsets.UTF_8));
    }

    private static void writeFilePart(
            OutputStream os, String boundary, String fieldName,
            String fileName, String mimeType, byte[] data) throws IOException {
        String header = "--" + boundary + "\r\n" +
                "Content-Disposition: form-data; name=\"" + fieldName + "\"; filename=\"" + fileName + "\"\r\n" +
                "Content-Type: " + mimeType + "\r\n\r\n";
        os.write(header.getBytes(StandardCharsets.UTF_8));
        os.write(data);
        os.write("\r\n".getBytes(StandardCharsets.UTF_8));
    }

    private static byte[] readFileBytes(File file) throws IOException {
        try (InputStream is = new BufferedInputStream(new FileInputStream(file))) {
            return readStream(is);
        }
    }

    private static byte[] readStream(InputStream is) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = is.read(buf)) != -1) {
            bos.write(buf, 0, n);
        }
        return bos.toByteArray();
    }

    private static String guessMimeType(String fileName) {
        String lower = fileName.toLowerCase();
        if (lower.endsWith(".mp3")) return "audio/mpeg";
        if (lower.endsWith(".wav")) return "audio/wav";
        if (lower.endsWith(".m4a") || lower.endsWith(".mp4")) return "audio/mp4";
        return "audio/ogg";
    }

    private static String stripTrailingSlash(String s) {
        while (s.endsWith("/")) s = s.substring(0, s.length() - 1);
        return s;
    }
}
