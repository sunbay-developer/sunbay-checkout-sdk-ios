// DEV ONLY. This server holds merchant API credentials. In production, create the session in YOUR backend; never put the API key in an app.
/**
 * Dev-only session server for the iOS SDK Example app and real-API tests.
 *   POST /api/create-session  -> { sessionId, checkoutClientSecret, customerAccessSecret|null }
 *   GET  /healthz             -> { ok, hasCredentials, warning }
 * Dependency-free; Node 20.6+.  Run: node Example/DevServer/server.mjs
 */

import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { createSession, HAS_CREDENTIALS, DEV_WARNING, RequestError } from './session.mjs';
import { log } from './log.mjs';

// Defaults to all interfaces so a real device on the same LAN can reach it. This exposes an
// unauthenticated, credential-backed endpoint on the network: use a trusted network only, or set
// HOST=127.0.0.1 to keep it on loopback.
const HOST = process.env.HOST ?? '0.0.0.0';
const PORT = Number(process.env.PORT ?? 8095);

/** Non-internal IPv4 addresses of this machine, for printing the LAN URL. */
function lanAddresses() {
    return Object.values(networkInterfaces())
        .flat()
        .filter((a) => a && a.family === 'IPv4' && !a.internal)
        .map((a) => a.address);
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        req.on('error', reject);
    });
}

/** Business fields of an incoming create-session request worth logging. */
function summarizeInput(input) {
    return {
        amount: input.amount,
        taxAmount: input.taxAmount,
        customerId: input.customerId,
        currency: input.currency,
        items: Array.isArray(input.items) ? input.items.length : undefined,
        collectBillingAddress: input.collectBillingAddress,
        collectShippingAddress: input.collectShippingAddress,
        allowSaveCard: input.allowSaveCard,
    };
}

function sendJson(res, status, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
    });
    res.end(body);
}

const server = createServer(async (req, res) => {
    const started = Date.now();
    res.on('finish', () => {
        log(`${req.method} ${req.url?.split('?')[0]} -> ${res.statusCode}`, {
            ms: Date.now() - started,
            from: req.socket.remoteAddress,
        });
    });
    try {
        const path = req.url?.split('?')[0];
        if (req.method === 'GET' && path === '/healthz') {
            sendJson(res, 200, { ok: true, hasCredentials: HAS_CREDENTIALS, warning: DEV_WARNING });
            return;
        }
        if (req.method === 'POST' && path === '/api/create-session') {
            if (!HAS_CREDENTIALS) {
                sendJson(res, 503, {
                    error: 'Merchant credentials missing. Copy .env.example to .env.local and fill in API_KEY / APP_ID / MERCHANT_ID.',
                });
                return;
            }
            let input;
            try {
                const raw = await readBody(req);
                input = raw ? JSON.parse(raw) : {};
            } catch {
                sendJson(res, 400, { error: 'request body is not valid JSON' });
                return;
            }
            log('create-session request', summarizeInput(input));
            try {
                sendJson(res, 200, await createSession(input));
            } catch (err) {
                if (err instanceof RequestError) {
                    log('create-session rejected', { error: err.message });
                    sendJson(res, err.status, { error: err.message });
                    return;
                }
                log('create-session FAILED', { code: err.code ?? null, error: err.message });
                sendJson(res, 502, { error: err.message, code: err.code });
            }
            return;
        }
        sendJson(res, 404, { error: 'not found' });
    } catch (err) {
        log('internal error', { error: err.message ?? String(err) });
        sendJson(res, 500, { error: err.message ?? 'internal error' });
    }
});

server.listen(PORT, HOST, () => {
    console.log(`\n\x1b[41m\x1b[97m ${DEV_WARNING} \x1b[0m\n`);
    const hosts = HOST === '0.0.0.0' ? ['127.0.0.1', ...lanAddresses()] : [HOST];
    for (const host of hosts) {
        console.log(`  session: POST http://${host}:${PORT}/api/create-session`);
        console.log(`  healthz: GET  http://${host}:${PORT}/healthz`);
    }
    if (HOST === '0.0.0.0') {
        console.log('  \x1b[33mListening on all interfaces (LAN-reachable). Trusted networks only; HOST=127.0.0.1 for loopback.\x1b[0m');
    }
    console.log(`  credentials: ${HAS_CREDENTIALS ? 'present' : 'MISSING'}\n`);
});
