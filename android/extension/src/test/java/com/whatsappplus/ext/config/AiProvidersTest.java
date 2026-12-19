package com.whatsappplus.ext.config;

import org.junit.Test;
import static org.junit.Assert.*;

public class AiProvidersTest {
    @Test
    public void allNineProvidersAreRegistered() {
        assertEquals(9, AiProviders.all().size());
        assertEquals("Google Gemini", AiProviders.get("google").label);
        assertEquals("OpenAI", AiProviders.get("openai").label);
        assertEquals("Groq", AiProviders.get("groq").label);
        assertEquals("DeepSeek", AiProviders.get("deepseek").label);
        assertEquals("Anthropic Claude", AiProviders.get("anthropic").label);
        assertEquals("Mistral AI", AiProviders.get("mistral").label);
        assertEquals("xAI Grok", AiProviders.get("xai").label);
        assertEquals("OpenRouter", AiProviders.get("openrouter").label);
        assertEquals("OpenAI-Compatible (Custom)", AiProviders.get("openai-compatible").label);
    }

    @Test
    public void unknownProviderFallsBackToGoogle() {
        assertEquals("google", AiProviders.get("nonexistent").id);
        assertEquals("google", AiProviders.get(null).id);
    }
}
