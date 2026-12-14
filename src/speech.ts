// Speech-to-text and text-to-speech through OpenAI or Groq.
import axios from 'axios';
import fs from 'fs';
import FormData from 'form-data';
import { config } from './config';

function describeSpeechError(error: unknown): string {
  const err = error as { message?: string; response?: { status?: number; data?: unknown } };
  const status = err.response?.status;
  const body = err.response?.data;
  const detail = typeof body === 'string' ? body : body ? JSON.stringify(body) : '';
  return `Speech API${status ? ` HTTP ${status}` : ''}: ${detail || err.message || 'request failed'}`;
}

export async function transcribe(filePath: string): Promise<string> {
  const form = new FormData();
  form.append('model', config.speech.sttModel);
  form.append('file', fs.createReadStream(filePath));
  try {
    const res = await axios.post(`${config.openai.baseUrl}/audio/transcriptions`, form, {
      headers: { ...form.getHeaders(), Authorization: `Bearer ${config.openai.apiKey}` },
    });
    return res.data.text;
  } catch (error) {
    throw new Error(describeSpeechError(error));
  }
}

export async function synthesize(text: string): Promise<Buffer> {
  try {
    const groq = config.provider === 'groq';
    const res = await axios.post(
      `${config.openai.baseUrl}/audio/speech`,
      groq
        ? { model: config.speech.ttsModel, input: text, voice: config.speech.ttsVoice, response_format: 'wav' }
        : { model: config.speech.ttsModel, input: text, voice: config.speech.ttsVoice, response_format: 'mp3', speed: 1.0 },
      {
        headers: { Authorization: `Bearer ${config.openai.apiKey}`, 'Content-Type': 'application/json' },
        responseType: 'arraybuffer',
      },
    );
    return Buffer.from(res.data);
  } catch (error) {
    throw new Error(describeSpeechError(error));
  }
}
