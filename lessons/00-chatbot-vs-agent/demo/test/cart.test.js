import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cartTotal } from '../src/cart.js';

test('没有折扣时，总价是单价乘数量之和', () => {
  assert.equal(cartTotal([{ price: 100, qty: 2 }, { price: 50, qty: 1 }]), 250);
});

test('打九折（折扣 10%）', () => {
  assert.equal(cartTotal([{ price: 100, qty: 2 }], 10), 180);
});
