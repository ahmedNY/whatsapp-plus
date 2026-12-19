package com.whatsappplus.ext.config;

import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Full port of desktop WhatsApp Plus AI providers (src/providers.ts).
 */
public final class AiProviders {
    public static final String MODE_AUTO = "auto";
    public static final String MODE_WHISPER = "whisper";
    public static final String MODE_MULTIMODAL = "multimodal";

    public static final class ModelOption {
        public final String id;
        public final String label;

        public ModelOption(String id, String label) {
            this.id = id;
            this.label = label;
        }
    }

    public static final class ProviderDef {
        public final String id;
        public final String label;
        public final String envKey;
        public final boolean supportsAudio;
        public final String audioMode;
        public final String defaultBaseUrl;
        public final String defaultModel;
        public final String defaultSummaryModel;
        public final List<ModelOption> audioModels;
        public final List<ModelOption> summaryModels;

        public ProviderDef(
                String id,
                String label,
                String envKey,
                boolean supportsAudio,
                String audioMode,
                String defaultBaseUrl,
                String defaultModel,
                String defaultSummaryModel,
                List<ModelOption> audioModels,
                List<ModelOption> summaryModels) {
            this.id = id;
            this.label = label;
            this.envKey = envKey;
            this.supportsAudio = supportsAudio;
            this.audioMode = audioMode;
            this.defaultBaseUrl = defaultBaseUrl;
            this.defaultModel = defaultModel;
            this.defaultSummaryModel = defaultSummaryModel;
            this.audioModels = Collections.unmodifiableList(audioModels);
            this.summaryModels = Collections.unmodifiableList(summaryModels);
        }
    }

    private static final Map<String, ProviderDef> PROVIDERS = new LinkedHashMap<>();

    static {
        add(new ProviderDef(
                "google", "Google Gemini", "GEMINI_API_KEY", true, MODE_MULTIMODAL,
                "https://generativelanguage.googleapis.com/v1beta",
                "gemini-2.5-flash", "gemini-2.5-flash-lite",
                Arrays.asList(
                        new ModelOption("gemini-2.5-flash", "gemini-2.5-flash (Fast & Accurate)"),
                        new ModelOption("gemini-2.5-flash-lite", "gemini-2.5-flash-lite (Cheapest)"),
                        new ModelOption("gemini-3.5-transcribe", "gemini-3.5-transcribe"),
                        new ModelOption("gemini-3.5-flash", "gemini-3.5-flash")
                ),
                Arrays.asList(
                        new ModelOption("gemini-2.5-flash-lite", "gemini-2.5-flash-lite (Cheapest)"),
                        new ModelOption("gemini-2.5-flash", "gemini-2.5-flash (General)"),
                        new ModelOption("gemini-3.5-flash-lite", "gemini-3.5-flash-lite")
                )));

        add(new ProviderDef(
                "openai", "OpenAI", "OPENAI_API_KEY", true, MODE_WHISPER,
                "https://api.openai.com/v1",
                "gpt-4o-mini-transcribe", "gpt-4.1-mini",
                Arrays.asList(
                        new ModelOption("gpt-4o-mini-transcribe", "gpt-4o-mini-transcribe (Fast & Cheap)"),
                        new ModelOption("gpt-4o-transcribe", "gpt-4o-transcribe (Highest Accuracy)"),
                        new ModelOption("whisper-1", "whisper-1 (Classic Whisper)")
                ),
                Arrays.asList(
                        new ModelOption("gpt-4.1-mini", "gpt-4.1-mini"),
                        new ModelOption("gpt-4.1-nano", "gpt-4.1-nano (Cheapest)"),
                        new ModelOption("gpt-4o-mini", "gpt-4o-mini")
                )));

        add(new ProviderDef(
                "groq", "Groq", "GROQ_API_KEY", true, MODE_WHISPER,
                "https://api.groq.com/openai/v1",
                "whisper-large-v3-turbo", "llama-3.3-70b-versatile",
                Arrays.asList(
                        new ModelOption("whisper-large-v3-turbo", "whisper-large-v3-turbo (Ultra-Fast)"),
                        new ModelOption("whisper-large-v3", "whisper-large-v3 (High Accuracy)")
                ),
                Arrays.asList(
                        new ModelOption("llama-3.3-70b-versatile", "llama-3.3-70b-versatile"),
                        new ModelOption("llama-3.1-8b-instant", "llama-3.1-8b-instant (Fastest)")
                )));

        add(new ProviderDef(
                "deepseek", "DeepSeek", "DEEPSEEK_API_KEY", false, MODE_MULTIMODAL,
                "https://api.deepseek.com/v1",
                "deepseek-chat", "deepseek-chat",
                Arrays.asList(
                        new ModelOption("deepseek-chat", "deepseek-chat (Summary / Gateway)"),
                        new ModelOption("deepseek-reasoner", "deepseek-reasoner (Summary / Gateway)")
                ),
                Arrays.asList(
                        new ModelOption("deepseek-chat", "deepseek-chat (V3)"),
                        new ModelOption("deepseek-reasoner", "deepseek-reasoner (R1)")
                )));

        add(new ProviderDef(
                "anthropic", "Anthropic Claude", "ANTHROPIC_API_KEY", false, MODE_MULTIMODAL,
                "https://api.anthropic.com/v1",
                "claude-haiku-4-5", "claude-haiku-4-5",
                Arrays.asList(
                        new ModelOption("claude-haiku-4-5", "claude-haiku-4-5 (Summary)"),
                        new ModelOption("claude-sonnet-4-5", "claude-sonnet-4-5 (Summary)")
                ),
                Arrays.asList(
                        new ModelOption("claude-haiku-4-5", "claude-haiku-4-5 (Fast)"),
                        new ModelOption("claude-sonnet-4-5", "claude-sonnet-4-5")
                )));

        add(new ProviderDef(
                "mistral", "Mistral AI", "MISTRAL_API_KEY", true, MODE_WHISPER,
                "https://api.mistral.ai/v1",
                "voxtral-mini-latest", "mistral-small-latest",
                Arrays.asList(
                        new ModelOption("voxtral-mini-latest", "voxtral-mini-latest"),
                        new ModelOption("voxtral-small-latest", "voxtral-small-latest")
                ),
                Arrays.asList(
                        new ModelOption("mistral-small-latest", "mistral-small-latest"),
                        new ModelOption("mistral-large-latest", "mistral-large-latest")
                )));

        add(new ProviderDef(
                "xai", "xAI Grok", "XAI_API_KEY", false, MODE_MULTIMODAL,
                "https://api.x.ai/v1",
                "grok-3-mini", "grok-3-mini",
                Arrays.asList(
                        new ModelOption("grok-3-mini", "grok-3-mini (Summary)"),
                        new ModelOption("grok-3", "grok-3 (Summary)")
                ),
                Arrays.asList(
                        new ModelOption("grok-3-mini", "grok-3-mini"),
                        new ModelOption("grok-3", "grok-3")
                )));

        add(new ProviderDef(
                "openrouter", "OpenRouter", "OPENROUTER_API_KEY", true, MODE_MULTIMODAL,
                "https://openrouter.ai/api/v1",
                "google/gemini-2.5-flash", "google/gemini-2.5-flash-lite",
                Arrays.asList(
                        new ModelOption("google/gemini-2.5-flash", "google/gemini-2.5-flash"),
                        new ModelOption("openai/gpt-4o-audio-preview", "openai/gpt-4o-audio-preview")
                ),
                Arrays.asList(
                        new ModelOption("google/gemini-2.5-flash-lite", "google/gemini-2.5-flash-lite"),
                        new ModelOption("anthropic/claude-3.5-haiku", "anthropic/claude-3.5-haiku")
                )));

        add(new ProviderDef(
                "openai-compatible", "OpenAI-Compatible (Custom)", "OPENAI_COMPATIBLE_API_KEY", true, MODE_AUTO,
                "",
                "whisper-1", "gpt-4o-mini",
                Arrays.asList(
                        new ModelOption("whisper-1", "whisper-1"),
                        new ModelOption("gpt-4o-mini-transcribe", "gpt-4o-mini-transcribe")
                ),
                Arrays.asList(
                        new ModelOption("gpt-4o-mini", "gpt-4o-mini")
                )));
    }

    private static void add(ProviderDef def) {
        PROVIDERS.put(def.id, def);
    }

    public static List<ProviderDef> all() {
        return Arrays.asList(PROVIDERS.values().toArray(new ProviderDef[0]));
    }

    public static ProviderDef get(String id) {
        if (id != null && PROVIDERS.containsKey(id)) {
            return PROVIDERS.get(id);
        }
        return PROVIDERS.get("google");
    }

    private AiProviders() {}
}
