// DEV ONLY. This server holds merchant API credentials. In production, create the session in YOUR backend; never put the API key in an app.
/**
 * Dev-only checkout-session helper for the iOS SDK Example and real-API tests.
 *
 * Creates a checkout session via the open platform using the merchant key held
 * on this machine and returns { sessionId, checkoutClientSecret,
 * customerAccessSecret }. Dependency-free; Node 20.6+.
 *
 * Credentials are loaded from Example/DevServer/.env.local (git-ignored).
 */

import { log, summarizeCreateSessionPayload, summarizeCreateSessionResponse } from './log.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

try {
    process.loadEnvFile(join(__dirname, '.env.local'));
} catch {
    // No .env.local: createSession() reports missing credentials.
}

export const DEV_WARNING =
    'DEV ONLY. This server holds merchant API credentials. In production, create the session in YOUR backend; never put the API key in an app.';

/** Default order amount in MAJOR units (e.g. dollars). */
export const DEFAULT_AMOUNT = 0.01;

export const CONFIG = {
    openApiUrl: process.env.OPEN_API_URL ?? 'https://open.sunbay-dev.com',
    apiKey: process.env.API_KEY,
    appId: process.env.APP_ID,
    merchantId: process.env.MERCHANT_ID,
    currency: process.env.CURRENCY ?? 'USD',
    customerId: process.env.CUSTOMER_ID,
};

export const HAS_CREDENTIALS = Boolean(CONFIG.apiKey && CONFIG.appId && CONFIG.merchantId);

/** Convert a MAJOR-unit amount to minor units: 0.01 -> 1. */
function toMinorUnits(major) {
    return Math.round(Number(major) * 100);
}

/** A caller mistake; the server maps it to its `status` (HTTP 400) instead of a 502. */
export class RequestError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.name = 'RequestError';
        this.status = status;
    }
}

/**
 * Pure payload builder.
 * @param {object} input  { amount?, taxAmount?, customerId?, items? [{name, quantity, unitPrice (minor units)}], description?, returnUrl?, currency?, collectBillingAddress?, collectShippingAddress?, allowSaveCard? }
 * @throws {RequestError} when `allowSaveCard` is true and no customerId is available (the backend requires one, code C17)
 * @param {object} config { appId, merchantId, currency, customerId }
 * @param {number} now    epoch millis, used for request/order ids
 */
export function buildCreateSessionPayload(input, config, now) {
    const items =
        Array.isArray(input.items) && input.items.length > 0
            ? input.items
            : [
                  {
                      name: 'SDK iOS Item',
                      unitPrice: toMinorUnits(input.amount ?? DEFAULT_AMOUNT),
                      quantity: 1,
                  },
              ];
    const orderAmount = items.reduce((sum, i) => sum + Number(i.unitPrice) * Number(i.quantity), 0);
    // Tax is whatever the caller sends (major units, default 0); nothing is added automatically.
    const taxAmount = toMinorUnits(input.taxAmount ?? 0);
    const id = `IOS${now}`;
    const customerId = (typeof input.customerId === 'string' && input.customerId.trim()) || config.customerId;
    const allowSaveCard = input.allowSaveCard ?? true;
    if (allowSaveCard && !customerId) {
        throw new RequestError(
            'allowSaveCard requires a customerId: send customerId in the request or set CUSTOMER_ID, or send allowSaveCard: false.'
        );
    }

    return {
        appId: config.appId,
        // v2 sessions are always multi-attempt (the buyer can retry after a failed payment).
        referenceOrderId: id,
        merchantId: config.merchantId,
        // The caller's user identifier (saved cards are scoped to it); falls back to the configured one.
        customerId,
        amount: {
            orderAmount,
            taxAmount,
            priceCurrency: input.currency ?? config.currency,
        },
        description: input.description ?? 'SDK iOS dev order',
        productList: items,
        collectBillingAddress: input.collectBillingAddress ?? false,
        collectShippingAddress: input.collectShippingAddress ?? false,
        merchantReturnUrl: input.returnUrl ?? '',
        notifyUrl: input.returnUrl ?? '',
        allowSaveCard,
        sessionType: 'sdk',
    };
}

/**
 * Create a checkout session upstream.
 * @returns {Promise<{sessionId:string, checkoutClientSecret:string|null, customerAccessSecret:string|null}>}
 */
export async function createSession(input = {}) {
    if (!HAS_CREDENTIALS) {
        throw new Error(
            'Merchant credentials missing. Copy .env.example to .env.local and fill in API_KEY / APP_ID / MERCHANT_ID.'
        );
    }
    const now = Date.now();
    const payload = buildCreateSessionPayload(input, CONFIG, now);
    const url = `${CONFIG.openApiUrl}/v2/checkout/session/create`;
    log('create-session -> upstream', { url, ...summarizeCreateSessionPayload(payload) });
    const started = Date.now();

    const res = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${CONFIG.apiKey}`,
            'X-Client-Request-Id': payload.referenceOrderId,
            'X-Timestamp': String(now),
        },
        body: JSON.stringify(payload),
    });

    let data = null;
    try {
        data = await res.json();
    } catch(err) {
        // Non-JSON upstream body (for example a gateway HTML page); reported below.
        console.error(err)
    }
    log('create-session <- upstream', {
        ms: Date.now() - started,
        ...summarizeCreateSessionResponse(res.status, data),
    });
    if (!data) {
        const err = new Error(`upstream create-session returned a non-JSON body (HTTP ${res.status})`);
        err.code = `HTTP_${res.status}`;
        throw err;
    }
    if (data.code !== '0' || !data.data?.sessionId) {
        const err = new Error(data.msg || `upstream create-session failed (code=${data.code})`);
        err.code = data.code;
        throw err;
    }
    return {
        sessionId: data.data.sessionId,
        checkoutClientSecret: data.data.checkoutClientSecret ?? null,
        customerAccessSecret: data.data.customerAccessSecret ?? null,
    };
}
