import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkout } from '../src/checkout.js';

test('没有优惠，不满 99 元加运费', () => {
  assert.deepEqual(checkout([{ price: 50, qty: 1 }]), { subtotal: 50, discount: 0, shipping: 10, total: 60 });
});

test('先用优惠码，再打会员折扣', () => {
  assert.deepEqual(checkout([{ price: 100, qty: 2 }], { coupon: 'SAVE10', member: true }), {
    subtotal: 200,
    discount: 29,
    shipping: 0,
    total: 171,
  });
});

test('满减以后刚好过了免运费线', () => {
  assert.deepEqual(checkout([{ price: 59.9, qty: 2 }], { coupon: 'MINUS20' }), {
    subtotal: 119.8,
    discount: 20,
    shipping: 0,
    total: 99.8,
  });
});

test('金额四舍五入到分', () => {
  assert.deepEqual(checkout([{ price: 33.33, qty: 3 }], { member: true }), {
    subtotal: 99.99,
    discount: 5,
    shipping: 10,
    total: 104.99,
  });
});
