import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyCoupon } from '../src/coupon.js';

test('SAVE10 打九折', () => {
  assert.equal(applyCoupon(200, 'SAVE10'), 180);
});

test('MINUS20 满 100 减 20', () => {
  assert.equal(applyCoupon(150, 'MINUS20'), 130);
});

test('MINUS20 不满 100 不减', () => {
  assert.equal(applyCoupon(80, 'MINUS20'), 80);
});

test('不认识的优惠码会报错', () => {
  assert.throws(() => applyCoupon(100, 'FREE'), /无效的优惠码/);
});
