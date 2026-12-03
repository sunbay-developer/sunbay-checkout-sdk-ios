import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCreateSessionPayload, RequestError } from '../session.mjs';

const config = { appId: 'a', merchantId: 'm', currency: 'USD', customerId: 'cust-1' };
const NOW = 1700000000000;

test('builds an sdk session payload with COF enabled', () => {
    const p = buildCreateSessionPayload({ amount: 9.99 }, config, NOW);
    assert.equal(p.sessionType, 'sdk');
    assert.equal(p.customerId, 'cust-1');
    assert.equal(p.allowSaveCard, true);
    assert.equal(p.supportStoreCard, undefined, 'legacy name is silently ignored by the backend');
    assert.equal(p.amount.orderAmount, 999);
    assert.equal(p.amount.taxAmount, 0, 'no tax unless requested');
    assert.equal(p.productList[0].unitPrice, 999);
    assert.equal(p.productList[0].quantity, 1);
    assert.equal(p.productList[0].amount, undefined);
    assert.equal(p.productList[0].num, undefined);
    assert.equal(p.collectBillingAddress, false);
    assert.equal(p.transactionRequestId, undefined, 'removed from v2 create');
    assert.ok(p.referenceOrderId.startsWith('IOS'));
});

test('taxAmount is sent as given, in major units', () => {
    const p = buildCreateSessionPayload({ amount: 1, taxAmount: 0.08 }, config, NOW);
    assert.equal(p.amount.orderAmount, 100);
    assert.equal(p.amount.taxAmount, 8);
});

test('customerId comes from the request, else the configured one', () => {
    assert.equal(buildCreateSessionPayload({ customerId: 'user-42' }, config, NOW).customerId, 'user-42');
    assert.equal(buildCreateSessionPayload({ customerId: '  ' }, config, NOW).customerId, 'cust-1');
    assert.equal(buildCreateSessionPayload({}, config, NOW).customerId, 'cust-1');
});

test('explicit items win over amount', () => {
    const items = [{ name: 'X', unitPrice: 500, quantity: 2 }];
    const p = buildCreateSessionPayload({ amount: 9.99, items }, config, NOW);
    assert.equal(p.amount.orderAmount, 1000);
    assert.deepEqual(p.productList, items);
});

test('allowSaveCard defaults to true and can be turned off per request', () => {
    const cfg = { appId: 'a', merchantId: 'm', currency: 'USD', customerId: 'c' };
    assert.equal(buildCreateSessionPayload({}, cfg, 1).allowSaveCard, true);
    assert.equal(buildCreateSessionPayload({ allowSaveCard: false }, cfg, 1).allowSaveCard, false);
});

test('allowSaveCard true without any customerId is rejected with a 400 RequestError', () => {
    const cfg = { appId: 'a', merchantId: 'm', currency: 'USD', customerId: undefined };
    assert.throws(
        () => buildCreateSessionPayload({ allowSaveCard: true }, cfg, 1),
        (err) => err instanceof RequestError && err.status === 400 && /customerId/.test(err.message)
    );
    assert.throws(() => buildCreateSessionPayload({ customerId: '  ' }, cfg, 1), RequestError);
});

test('allowSaveCard false does not need a customerId', () => {
    const cfg = { appId: 'a', merchantId: 'm', currency: 'USD', customerId: undefined };
    assert.equal(buildCreateSessionPayload({ allowSaveCard: false }, cfg, 1).allowSaveCard, false);
});
