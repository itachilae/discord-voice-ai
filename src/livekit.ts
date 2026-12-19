import { createServer, IncomingMessage, ServerResponse } from 'http';
import { timingSafeEqual } from 'crypto';
import { AccessToken } from 'livekit-server-sdk';

const TOKEN_PATH = '/api/livekit/token';
const ROOM_NAME = process.env.JARVIS_LIVEKIT_ROOM?.trim() || 'jarvis-main';

function json(res: ServerResponse, status: number, body: Record<string, unknown>): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(body));
}

function authorized(req: IncomingMessage): boolean {
  const expected = process.env.JARVIS_WEB_TOKEN || process.env.JARVIS_BOT_SECRET;
  const supplied = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7)
    : '';
  if (!expected || !supplied) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += part.length;
    if (size > 4096) throw new Error('Request body too large.');
    chunks.push(part);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

/**
 * Starts a small authenticated token endpoint for the JARVIS website backend.
 * The website's server must call this endpoint with JARVIS_WEB_TOKEN; never
 * expose that shared secret or the LiveKit API secret in browser JavaScript.
 */
export function startLiveKitTokenServer(): void {
  const port = Number(process.env.LIVEKIT_TOKEN_PORT || process.env.PORT || 3000);
  const server = createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/healthz') {
      json(res, 200, { ok: true, livekitConfigured: Boolean(
        process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY &&
        process.env.LIVEKIT_API_SECRET && (process.env.JARVIS_WEB_TOKEN || process.env.JARVIS_BOT_SECRET),
      ) });
      return;
    }

    if (req.method !== 'POST' || req.url !== TOKEN_PATH) {
      json(res, 404, { error: 'Not found.' });
      return;
    }

    if (!authorized(req)) {
      json(res, 401, { error: 'Unauthorized.' });
      return;
    }

    const livekitUrl = process.env.LIVEKIT_URL?.trim();
    const apiKey = process.env.LIVEKIT_API_KEY;
    const apiSecret = process.env.LIVEKIT_API_SECRET;
    if (!livekitUrl || !apiKey || !apiSecret) {
      json(res, 503, { error: 'LiveKit server configuration is incomplete.' });
      return;
    }

    try {
      const payload = await readJson(req) as { identity?: unknown };
      const identity = typeof payload?.identity === 'string' ? payload.identity.trim() : '';
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(identity)) {
        json(res, 400, { error: 'identity must be 1–64 letters, numbers, underscores, or hyphens.' });
        return;
      }

      const accessToken = new AccessToken(apiKey, apiSecret, {
        identity,
        ttl: 600,
      });
      accessToken.addGrant({
        roomJoin: true,
        room: ROOM_NAME,
        canPublish: true,
        canSubscribe: true,
      });

      json(res, 200, {
        serverUrl: livekitUrl,
        room: ROOM_NAME,
        identity,
        token: await accessToken.toJwt(),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Invalid request.';
      json(res, 400, { error: message.slice(0, 160) });
    }
  });

  server.listen(port, '0.0.0.0', () => {
    console.info(`LiveKit token endpoint listening on port ${port}.`);
  });
  server.on('error', (error) => {
    console.error(`LiveKit token endpoint failed: ${error.message}`);
  });
}
