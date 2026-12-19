import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { TranscriptCache, TranslationCache } from '../src/cache.js';
import {
  getProviderApiKey,
  loadEnv,
  maskApiKey,
  saveProviderApiKey,
  saveUserApiKey,
  SettingsStore,
} from '../src/config.js';
import { SUPPORTED_LANGUAGES } from '../src/languages.js';
import { buildToastXml, escapeXml, makeToastTag } from '../src/notifier.js';
import {
  normalizeAudioMimeType,
  parseCustomHeaders,
  resolveEffectiveAudioMode,
  VoiceTranscriber,
} from '../src/transcriber.js';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'wa-plus-test-'));
}

test('SettingsStore persists defaults and updates atomically', () => {
  const dir = makeTempDir();
  try {
    const store = new SettingsStore(dir);
    const initial = store.get();
    assert.equal(initial.autoTranscribe, true);
    assert.equal(initial.summarize, false);
    assert.equal(initial.suppressVoiceNotifications, false);
    assert.equal(initial.cdpPort, 19222);

    store.update({
      summarize: true,
      suppressVoiceNotifications: true,
      model: 'gemini-3.5-flash-lite',
    });
    const reloaded = new SettingsStore(dir);
    assert.equal(reloaded.get().summarize, true);
    assert.equal(reloaded.get().suppressVoiceNotifications, true);
    assert.equal(reloaded.get().model, 'gemini-3.5-flash-lite');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('TranscriptCache saves, retrieves, and maps transcripts', () => {
  const dir = makeTempDir();
  try {
    const cacheFile = path.join(dir, 'transcripts.json');
    const cache = new TranscriptCache(cacheFile);
    assert.equal(cache.has('msg-1'), false);

    cache.set({
      messageId: 'msg-1',
      chatId: '12345@c.us',
      senderName: 'Ahmed',
      transcript: 'مرحبا كيف حالك',
      summary: 'Greeting asking how you are.',
      model: 'gemini-3.5-transcribe',
      createdAt: new Date().toISOString(),
    });

    const reloaded = new TranscriptCache(cacheFile);
    assert.equal(reloaded.has('msg-1'), true);
    assert.equal(reloaded.get('msg-1')?.transcript, 'مرحبا كيف حالك');
    assert.deepEqual(reloaded.getAllMap(), { 'msg-1': 'مرحبا كيف حالك' });
    assert.deepEqual(reloaded.getAllRenderMap(true), {
      'msg-1': { transcript: 'مرحبا كيف حالك', summary: 'Greeting asking how you are.' },
    });
    assert.deepEqual(reloaded.getAllRenderMap(false), {
      'msg-1': { transcript: 'مرحبا كيف حالك', summary: undefined },
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('VoiceTranscriber deduplicates concurrent requests and formats MIME type', async () => {
  let callCount = 0;
  const mockGenerateText = (async (opts: unknown) => {
    callCount += 1;
    await new Promise((r) => setTimeout(r, 25));
    const o = opts as { messages: Array<{ content: Array<{ mediaType?: string }> }> };
    assert.equal(o.messages[0].content[1].mediaType, 'audio/ogg');
    return { text: '  Hello world!  ' };
  }) as unknown as typeof import('ai').generateText;

  const transcriber = new VoiceTranscriber('test-key', mockGenerateText);
  const buf = Buffer.from('fake-ogg-bytes');

  const [a, b] = await Promise.all([
    transcriber.transcribe({
      messageId: 'same-id',
      audioBuffer: buf,
      mimeType: 'audio/ogg; codecs=opus',
      model: 'gemini-3.5-transcribe',
    }),
    transcriber.transcribe({
      messageId: 'same-id',
      audioBuffer: buf,
      mimeType: 'audio/ogg; codecs=opus',
      model: 'gemini-3.5-transcribe',
    }),
  ]);

  assert.equal(callCount, 1);
  assert.equal(a.transcript, 'Hello world!');
  assert.equal(b.transcript, 'Hello world!');
  assert.equal(normalizeAudioMimeType('audio/ogg; codecs=opus'), 'audio/ogg');
  assert.equal(normalizeAudioMimeType('application/ogg'), 'audio/ogg');
});

test('VoiceTranscriber summarizes in 2-step for gemini-3.5-transcribe and 1-shot JSON for flash-lite', async () => {
  const calls: string[] = [];
  const mockGenerateText = (async (opts: unknown) => {
    const o = opts as { messages: Array<{ content: unknown }> };
    const content = o.messages[0].content;
    if (Array.isArray(content)) {
      const promptText = (content[0] as { text: string }).text;
      calls.push(promptText.includes('JSON') ? 'audio-json' : 'audio-raw');
      return {
        text: promptText.includes('JSON')
          ? '{"transcript":"Full text here.","summary":"Short summary."}'
          : 'Full text here.',
      };
    }
    calls.push('text-summary');
    return { text: 'Short summary from text.' };
  }) as unknown as typeof import('ai').generateText;

  const transcriber = new VoiceTranscriber('test-key', mockGenerateText);
  const buf = Buffer.from('fake-ogg-bytes');

  const sttSum = await transcriber.transcribe({
    messageId: 'sum-1',
    audioBuffer: buf,
    model: 'gemini-3.5-transcribe',
    summarize: true,
  });
  assert.equal(sttSum.transcript, 'Full text here.');
  assert.equal(sttSum.summary, 'Short summary from text.');

  const flashSum = await transcriber.transcribe({
    messageId: 'sum-2',
    audioBuffer: buf,
    model: 'gemini-3.5-flash-lite',
    summarize: true,
  });
  assert.equal(flashSum.transcript, 'Full text here.');
  assert.equal(flashSum.summary, 'Short summary.');
  assert.deepEqual(calls, ['audio-raw', 'text-summary', 'audio-json']);
});

test('Notifier XML escaping handles Arabic, RTL, and XML special characters', () => {
  const escaped = escapeXml('Tom & Jerry <test> "hi" \'ok\'');
  assert.equal(escaped, 'Tom &amp; Jerry &lt;test&gt; &quot;hi&quot; &apos;ok&apos;');

  const xml = buildToastXml('أحمد & علي', 'السلام عليكم <script>');
  assert.ok(xml.includes('<text>أحمد &amp; علي</text>'));
  assert.ok(xml.includes('<text>السلام عليكم &lt;script&gt;</text>'));

  const t1 = makeToastTag('false_172988481728539@lid_3A1B7BE397B13E4D296F');
  const t2 = makeToastTag('false_172988481728539@lid_3A1B7BE397B13E4D296F');
  const t3 = makeToastTag('other-id');
  assert.equal(t1, t2);
  assert.notEqual(t1, t3);
  assert.equal(t1.length, 16);
});

test('maskApiKey and saveUserApiKey persist to user .env and load cleanly', () => {
  const dir = makeTempDir();
  const prevKey = process.env.GEMINI_API_KEY;
  try {
    assert.equal(maskApiKey(''), '');
    assert.equal(maskApiKey('AIzaSyTestKey12345678'), 'AIza••••5678');

    const envFile = saveUserApiKey('AIzaSySavedKey9988', dir);
    assert.ok(fs.existsSync(envFile));
    assert.equal(process.env.GEMINI_API_KEY, 'AIzaSySavedKey9988');

    delete process.env.GEMINI_API_KEY;
    loadEnv(path.join(dir, 'nonexistent.env'), dir);
    assert.equal(process.env.GEMINI_API_KEY, 'AIzaSySavedKey9988');
  } finally {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Multi-provider settings, DeepSeek API key, and OpenAI-compatible routing', async () => {
  const dir = makeTempDir();
  const prevDeepSeek = process.env.DEEPSEEK_API_KEY;
  try {
    const store = new SettingsStore(dir);
    store.update({
      provider: 'openai-compatible',
      model: 'whisper-1',
      summaryProvider: 'deepseek',
      summaryModel: 'deepseek-chat',
      advancedApi: {
        baseUrl: 'http://localhost:11434/v1',
        customModel: 'whisper-large-v3-turbo',
        summaryModel: '',
        audioMode: 'auto',
        headersJson: '{"X-Custom":"ok"}',
        organization: 'org-test',
      },
    });
    const reloaded = new SettingsStore(dir).get();
    assert.equal(reloaded.provider, 'openai-compatible');
    assert.equal(reloaded.summaryProvider, 'deepseek');
    assert.equal(reloaded.advancedApi.baseUrl, 'http://localhost:11434/v1');
    assert.equal(reloaded.advancedApi.customModel, 'whisper-large-v3-turbo');

    saveProviderApiKey('deepseek', 'sk-deepseek-test-1234', dir);
    assert.equal(getProviderApiKey('deepseek'), 'sk-deepseek-test-1234');

    assert.deepEqual(parseCustomHeaders('{"X-Title":"WhatsApp Plus"}'), {
      'X-Title': 'WhatsApp Plus',
    });
    assert.throws(() => parseCustomHeaders('{invalid'), /valid JSON/i);

    assert.equal(resolveEffectiveAudioMode('openai', 'gpt-4o-mini-transcribe'), 'whisper');
    assert.equal(resolveEffectiveAudioMode('groq', 'whisper-large-v3-turbo'), 'whisper');
    assert.equal(resolveEffectiveAudioMode('google', 'gemini-3.5-transcribe'), 'multimodal');
    assert.equal(
      resolveEffectiveAudioMode('openai-compatible', 'whisper-1', reloaded.advancedApi),
      'whisper'
    );
    assert.equal(
      resolveEffectiveAudioMode('openai-compatible', 'gpt-4o-audio', {
        ...reloaded.advancedApi,
        audioMode: 'multimodal',
      }),
      'multimodal'
    );

    // Whisper STT (OpenAI-compatible localhost without API key) + DeepSeek summary
    const stages: string[] = [];
    const mockTranscribe = (async () => {
      stages.push('whisper-stt');
      return { text: 'Please send the invoice by Friday.' };
    }) as unknown as typeof import('ai').transcribe;
    const mockGenerateText = (async () => {
      stages.push('deepseek-summary');
      return { text: 'Request to send the invoice by Friday.' };
    }) as unknown as typeof import('ai').generateText;

    const transcriber = new VoiceTranscriber('', mockGenerateText, mockTranscribe);
    const res = await transcriber.transcribe({
      messageId: 'multi-1',
      audioBuffer: Buffer.from('fake-audio'),
      provider: 'openai-compatible',
      model: 'whisper-1',
      summarize: true,
      summaryProvider: 'deepseek',
      summaryModel: 'deepseek-chat',
      advancedApi: reloaded.advancedApi,
    });
    assert.equal(res.transcript, 'Please send the invoice by Friday.');
    assert.equal(res.summary, 'Request to send the invoice by Friday.');
    assert.deepEqual(stages, ['whisper-stt', 'deepseek-summary']);

    // Selecting text-only DeepSeek directly for raw audio without custom gateway gives clear error
    await assert.rejects(
      () =>
        transcriber.transcribe({
          messageId: 'multi-err',
          audioBuffer: Buffer.from('fake-audio'),
          provider: 'deepseek',
          model: 'deepseek-chat',
        }),
      /text-only/i
    );
  } finally {
    if (prevDeepSeek === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = prevDeepSeek;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Preferred language setting, TranslationCache, and VoiceTranscriber.translateText', async () => {
  const dir = makeTempDir();
  try {
    assert.ok(SUPPORTED_LANGUAGES.length >= 90);
    assert.ok(SUPPORTED_LANGUAGES.some((l) => l.name === 'Arabic'));
    assert.ok(SUPPORTED_LANGUAGES.some((l) => l.name === 'Sudanese Arabic'));
    assert.ok(SUPPORTED_LANGUAGES.some((l) => l.name === 'English'));

    const store = new SettingsStore(dir);
    assert.equal(store.get().preferredLanguage, 'English');
    store.update({ preferredLanguage: 'Arabic' });
    assert.equal(new SettingsStore(dir).get().preferredLanguage, 'Arabic');

    const tCache = new TranslationCache(path.join(dir, 'translations.json'));
    tCache.set({
      messageId: 'msg-1',
      targetLanguage: 'Arabic',
      translatedText: 'مرحباً بالعالم',
      createdAt: new Date().toISOString(),
    });
    const reloadedCache = new TranslationCache(path.join(dir, 'translations.json'));
    assert.equal(reloadedCache.get('msg-1', 'Arabic')?.translatedText, 'مرحباً بالعالم');
    assert.equal(reloadedCache.get('msg-1', 'French'), undefined);

    let capturedPrompt = '';
    const mockGenerateText = (async (opts: unknown) => {
      const o = opts as { messages: Array<{ content: string }> };
      capturedPrompt = o.messages[0].content;
      return { text: 'Bonjour le monde' };
    }) as unknown as typeof import('ai').generateText;

    const transcriber = new VoiceTranscriber('test-key', mockGenerateText);
    const out = await transcriber.translateText('Hello world', 'French', {
      provider: 'google',
      model: 'gemini-3.5-transcribe',
    });
    assert.equal(out, 'Bonjour le monde');
    assert.ok(capturedPrompt.includes('French'));
    assert.ok(capturedPrompt.includes('Hello world'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
