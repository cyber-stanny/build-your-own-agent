import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shippingFee } from '../src/shipping.js';

test('不满 99 元收 10 元运费', () => {
  assert.equal(shippingFee(98.99), 10);
});

test('满 99 元免运费', () => {
  assert.equal(shippingFee(99), 0);
});
