// Central configuration. Every setting has a sensible default, so the only
// values that MUST appear in .env are the Discord credentials and the API key
// for the selected provider(s).

import 'dotenv/config';

export type Provider = 'openai' | 'anthropic' | 'groq' | 'gemini';

const DEFAULT_SYSTEM_PROMPT =
  'You are a helpful, friendly assistant. If you do not know the answer, just say so.';

const VOICE_STYLE =
  ' Your reply is read aloud by a text-to-speech engine, so it MUST be plain spoken '
  + 'text only. NEVER use Markdown or symbols of any kind: no asterisks, no bold or '
  + 'italics, no bullet points, no numbered lists, no headings or hashes, no backticks '
  + 'or code blocks, no emoji. Write exactly as you would say it out loud, in ordinary '
  + 'sentences. If you list things, say them in a sentence (for example "first... '
  + 'second..."), never as a formatted list.';
const FREE_STYLE =
  ' You are in a group voice call. If a message clearly is not meant for you, '
  + 'reply with exactly "[IGNORING]" and nothing else.';
const TEXT_STYLE =
  ' You are replying in a text chat, so you can use Markdown formatting when it helps.';

function str(name: string, fallback: string): string {
  const v = process.env[name];
  return v && v.length ? v : fallback;
}

function int(name: string, fallback: number): number {
  const v = process.env[name];
  const n = v ? parseInt(v, 10) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

function bool(name: string, fallback: boolean): boolean {
  const v = process.env[name];
  if (v === undefined || v === '') return fallback;
  return v.toLowerCase() === 'true';
}

function list(name: string, fallback: string): string[] {
  return str(name, fallback).split(',').map((s) => s.trim()).filter(Boolean);
}

const selectedProvider = str('LLM_PROVIDER', 'openai').toLowerCase() as Provider;
const selectedSpeechProvider = str('SPEECH_PROVIDER', str('LLM_PROVIDER', 'openai')).toLowerCase() as Provider;

// Accept the exact Railway variable shown in the user's dashboard ("FISH AUDIO"),
// plus conventional names for local development and future deployments.
const fishAudioApiKey = process.env['FISH AUDIO'] ?? process.env.FISH_AUDIO ?? process.env.FISH_API_KEY ?? '';

export const config = {
  discord: {
    token: process.env.DISCORD_TOKEN ?? '',
    appId: process.env.DISCORD_ID ?? '',
  },
  provider: selectedProvider,
  openai: {
    apiKey: selectedProvider === 'groq' ? (process.env.GROQ_API_KEY ?? '') : (process.env.OPENAI_API_KEY ?? ''),
    baseUrl: selectedProvider === 'groq' ? 'https://api.groq.com/openai/v1' : str('OPENAI_BASE_URL', 'https://api.openai.com/v1'),
    model: selectedProvider === 'groq' ? str('GROQ_MODEL', 'llama-3.3-70b-versatile') : str('OPENAI_MODEL', 'gpt-4o-mini'),
  },
  gemini: { apiKey: process.env.GEMINI_API_KEY ?? '', model: str('GEMINI_MODEL', 'gemini-3.8-flash'), ttsModel: str('GEMINI_TTS_MODEL', 'gemini-3.8-flash-lite-tts'), voice: str('GEMINI_TTS_VOICE', 'Kore') },
  fishAudio: {
    apiKey: fishAudioApiKey,
    model: str('FISH_AUDIO_MODEL', 's3-pro-free'),
    referenceId: str('FISH_AUDIO_VOICE_ID', str('FISH_AUDIO_REFERENCE_ID', '')),
  },
  anthropic: {
    apiKey: process.env.ANTHROPIC_API_KEY ?? '',
    baseUrl: str('ANTHROPIC_BASE_URL', 'https://api.anthropic.com'),
    model: str('ANTHROPIC_MODEL', 'claude-haiku-4-5'),
    version: str('ANTHROPIC_VERSION', '2023-06-01'),
    maxTokens: int('ANTHROPIC_MAX_TOKENS', 1024),
  },
  speech: {
    provider: selectedSpeechProvider,
    ttsProvider: str('TTS_PROVIDER', 'api').toLowerCase(),
    sttModel: selectedSpeechProvider === 'groq' ? str('GROQ_STT_MODEL', 'whisper-large-v3-turbo') : str('STT_MODEL', 'whisper-1'),
    ttsModel: selectedSpeechProvider === 'groq' ? str('GROQ_TTS_MODEL', 'canopylabs/orpheus-v1-english') : str('TTS_MODEL', 'tts-1'),
    ttsVoice: selectedSpeechProvider === 'groq' ? str('GROQ_TTS_VOICE', 'hannah') : str('TTS_VOICE', 'alloy'),
  },
  triggers: list('BOT_TRIGGERS', 'Jarvis,Assistant,Bot'),
  stopWords: list('STOP_WORDS', 'stop'),
  waitTime: int('WAIT_TIME', 1500),
  memoryTrimAt: int('MEMORY_TRIM_AT', 50),
  memoryKeep: int('MEMORY_KEEP', 20),
  memoryMaxTokens: int('MEMORY_MAX_TOKENS', 100000),
  vision: bool('VISION', true),
  systemPrompt: str('SYSTEM_PROMPT', DEFAULT_SYSTEM_PROMPT),
};

export function buildSystemPrompt(mode: 'voice' | 'voiceFree' | 'text'): string {
  const base = config.systemPrompt;
  if (mode === 'text') return base + TEXT_STYLE;
  if (mode === 'voiceFree') return base + VOICE_STYLE + FREE_STYLE;
  return base + VOICE_STYLE;
}

export function validateConfig(): void {
  const missing: string[] = [];
  if (!config.discord.token) missing.push('DISCORD_TOKEN');
  if (!config.discord.appId) missing.push('DISCORD_ID');
  if (missing.length) {
    throw new Error(`Missing required config: ${missing.join(', ')}. Copy .env.example to .env and fill it in.`);
  }
  if (config.provider === 'gemini' && !config.gemini.apiKey) {
    throw new Error('LLM_PROVIDER=gemini but GEMINI_API_KEY is not set.');
  }
  if (config.provider === 'anthropic' && !config.anthropic.apiKey) {
    throw new Error('LLM_PROVIDER=anthropic but ANTHROPIC_API_KEY is not set.');
  }
  if (config.provider === 'groq' && !config.openai.apiKey) {
    throw new Error('LLM_PROVIDER=groq but GROQ_API_KEY is not set.');
  }
  if (config.provider === 'openai' && !config.openai.apiKey) {
    throw new Error('LLM_PROVIDER=openai but OPENAI_API_KEY is not set.');
  }
  if (config.speech.provider === 'gemini' && !config.gemini.apiKey) {
    throw new Error('SPEECH_PROVIDER=gemini but GEMINI_API_KEY is not set.');
  }
  if (config.speech.provider === 'groq' && !process.env.GROQ_API_KEY) {
    throw new Error('SPEECH_PROVIDER=groq but GROQ_API_KEY is not set.');
  }
  if (config.speech.provider === 'anthropic') {
    throw new Error('Anthropic speech recognition is not supported by this bot.');
  }
  if (config.speech.ttsProvider === 'fish-audio' && !config.fishAudio.apiKey) {
    throw new Error('TTS_PROVIDER=fish-audio but the FISH AUDIO API key is not set.');
  }
}

export function speechConfigWarning(): string | null {
  if (config.speech.ttsProvider === 'fish-audio' && !config.fishAudio.apiKey) {
    return 'FISH AUDIO API key is not set, so Fish Audio speech synthesis will fail.';
  }
  if (config.speech.provider === 'gemini') return config.gemini.apiKey ? null : 'GEMINI_API_KEY is not set, so voice transcription will fail.';
  if (config.speech.provider === 'groq') return process.env.GROQ_API_KEY ? null : 'GROQ_API_KEY is not set, so voice transcription will fail.';
  if (!config.openai.apiKey) return 'OPENAI_API_KEY is not set, so voice transcription will fail.';
  return null;
}
