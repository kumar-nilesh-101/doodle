import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createParkingLot } from './lot.ts';

const lot1 = () => createParkingLot([{ small: 2, compact: 2, large: 2 }]);

test('parking is free until a rate is set', () => {
  const lot = lot1();
  assert.equal(lot.leave(lot.park('A', 'car', 0).id, 300).fee, 0);
});

test('every started hour is charged', () => {
  const lot = lot1();
  lot.setHourlyRate('car', 200);
  assert.equal(lot.leave(lot.park('A', 'car', 0).id, 60).fee, 200);
  assert.equal(lot.leave(lot.park('B', 'car', 0).id, 61).fee, 400);
});

test('stays under 15 minutes are free', () => {
  const lot = lot1();
  lot.setHourlyRate('car', 200);
  assert.equal(lot.leave(lot.park('A', 'car', 0).id, 14).fee, 0);
  assert.equal(lot.leave(lot.park('B', 'car', 0).id, 15).fee, 200);
});

test('rates are per vehicle type', () => {
  const lot = lot1();
  lot.setHourlyRate('motorcycle', 100);
  lot.setHourlyRate('truck', 500);
  assert.equal(lot.leave(lot.park('M', 'motorcycle', 0).id, 90).fee, 200);
  assert.equal(lot.leave(lot.park('T', 'truck', 0).id, 90).fee, 1000);
});
