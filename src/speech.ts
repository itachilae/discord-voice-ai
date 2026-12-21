// Speech-to-text and text-to-speech. STT uses the selected API provider;
// TTS can use Fish Audio, the selected API provider, or local eSpeak NG.
import axios from 'axios';
import fs from 'fs';
import FormData from 'form-data';
import { execFile } from 'child_process';
import { promisify } from 'util';
import os from 'os';
import path from 'path';
import { randomUUID } from 'crypto';
import ffmpegPath from 'ffmpeg-static';
import { config } from './config';

const execFileAsync = promisify(execFile);

function describeSpeechError(error: unknown): string {
  const err = error as { message?: string; response?: { status?: number; data?: unknown } };
  const status = err.response?.status;
  const body = err.response?.data;
  const detail = typeof body === 'string' ? body : body ? JSON.stringify(body) : '';
  return `Speech API${status ? ` HTTP ${status}` : ''}: ${detail || err.message || 'request failed'}`;
}

export async function transcribe(filePath: string): Promise<string> {
  if (config.speech.provider === 'gemini') {
    try {
      const audio = fs.readFileSync(filePath);
      const res = await axios.post(`https://generativelanguage.googleapis.com/v1beta/models/${config.gemini.model}:generateContent`, {
        contents: [{ parts: [{ text: 'Transcribe the spoken words exactly. Return only the transcript, with no commentary.' }, { inline_data: { mime_type: 'audio/mpeg', data: audio.toString('base64') } }] }],
      }, { headers: { 'x-goog-api-key': config.gemini.apiKey, 'Content-Type': 'application/json' } });
      return (res.data.candidates?.[0]?.content?.parts ?? []).map((p: {text?:string}) => p.text ?? '').join('').trim();
    } catch (error) { throw new Error(describeSpeechError(error)); }
  }
  const baseUrl = config.speech.provider === 'groq' ? 'https://api.groq.com/openai/v1' : config.openai.baseUrl;
  const apiKey = config.speech.provider === 'groq' ? (process.env.GROQ_API_KEY ?? '') : config.openai.apiKey;
  // One request per recording, with at most one delayed retry for a 429.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const form = new FormData();
    form.append('model', config.speech.sttModel);
    form.append('file', fs.createReadStream(filePath));
    try {
      const res = await axios.post(`${baseUrl}/audio/transcriptions`, form, {
        headers: { ...form.getHeaders(), Authorization: `Bearer ${apiKey}` },
      });
      return res.data.text;
    } catch (error) {
      const status = (error as { response?: { status?: number } }).response?.status;
      if (status === 429 && attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 2500));
        continue;
      }
      throw new Error(describeSpeechError(error));
    }
  }
  throw new Error('Speech transcription retry limit reached.');
}

async function synthesizeLocal(text: string): Promise<Buffer> {
  if (!ffmpegPath) throw new Error('FFmpeg is unavailable for local speech playback.');
  const id = randomUUID();
  const wavPath = path.join(os.tmpdir(), `jarvis-${id}.wav`);
  const mp3Path = path.join(os.tmpdir(), `jarvis-${id}.mp3`);
  try {
    await execFileAsync('espeak-ng', ['-v', 'en-us+m3', '-s', '165', '-w', wavPath, text], { timeout: 30000 });
    await execFileAsync(ffmpegPath, ['-y', '-i', wavPath, '-vn', '-codec:a', 'libmp3lame', '-b:a', '96k', mp3Path], { timeout: 30000 });
    return fs.readFileSync(mp3Path);
  } finally {
    try { fs.unlinkSync(wavPath); } catch { /* ignore */ }
    try { fs.unlinkSync(mp3Path); } catch { /* ignore */ }
  }
}

async function synthesizeFishAudio(text: string): Promise<Buffer> {
  const apiKey = config.fishAudio.apiKey;
  if (!apiKey) throw new Error('Fish Audio API key is missing. Set the Railway variable named FISH AUDIO.');
  const body: { text: string; format: string; reference_id?: string } = { text, format: 'mp3' };
  if (config.fishAudio.referenceId) body.reference_id = config.fishAudio.referenceId;
  const res = await axios.post('https://api.fish.audio/v1/tts', body, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      model: config.fishAudio.model,
    },
    responseType: 'arraybuffer',
    timeout: 60000,
  });
  const audio = Buffer.from(res.data);
  if (!audio.length) throw new Error('Fish Audio returned an empty audio response.');
  return audio;
}

export async function synthesize(text: string): Promise<Buffer> {
  if (config.speech.ttsProvider === 'local') return synthesizeLocal(text);
  try {
    if (config.speech.ttsProvider === 'fish-audio') {
      return await synthesizeFishAudio(text);
    }
    if (config.speech.provider === 'gemini') {
      const res = await axios.post(`https://generativelanguage.googleapis.com/v1beta/models/${config.gemini.ttsModel}:generateContent`, {
        contents: [{ parts: [{ text }] },
        ],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: config.gemini.voice } } } },
      }, { headers: { 'x-goog-api-key': config.gemini.apiKey, 'Content-Type': 'application/json' } });
      const audio = res.data.candidates?.[0]?.content?.parts?.find((p: {inlineData?:{data?:string}}) => p.inlineData?.data)?.inlineData?.data;
      if (!audio) throw new Error('Gemini returned no audio data.');
      return Buffer.from(audio, 'base64');
    }
    const baseUrl = config.speech.provider === 'groq' ? 'https://api.groq.com/openai/v1' : config.openai.baseUrl;
    const apiKey = config.speech.provider === 'groq' ? (process.env.GROQ_API_KEY ?? '') : config.openai.apiKey;
    const res = await axios.post(
      `${baseUrl}/audio/speech`,
      { model: config.speech.ttsModel, input: text, voice: config.speech.ttsVoice, response_format: 'mp3', speed: 1.0 },
      {
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        responseType: 'arraybuffer',
      },
    );
    return Buffer.from(res.data);
  } catch (error) {
    throw new Error(describeSpeechError(error));
  }
}
