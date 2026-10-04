import { applyDiscount } from './price.js';

export function cartTotal(items, discountPercent = 0) {
  const sum = items.reduce((total, item) => total + item.price * item.qty, 0);
  return applyDiscount(sum, discountPercent);
}
