import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createParkingLot } from './lot.ts';
import { LotFullError, ParkingError } from './parking.ts';

const level = (small: number, compact: number, large: number) => ({ small, compact, large });

test('a car gets the first compact spot on level 0', () => {
  const lot = createParkingLot([level(1, 2, 1)]);
  const t = lot.park('CAR-1', 'car', 0);
  assert.deepEqual({ level: t.level, size: t.size, spot: t.spot }, { level: 0, size: 'compact', spot: 0 });
  assert.equal(t.plate, 'CAR-1');
});

test('each vehicle takes the smallest size it fits', () => {
  const lot = createParkingLot([level(1, 1, 1)]);
  assert.equal(lot.park('M', 'motorcycle', 0).size, 'small');
  assert.equal(lot.park('C', 'car', 0).size, 'compact');
  assert.equal(lot.park('T', 'truck', 0).size, 'large');
});

test('a smaller size on a higher level beats a bigger size on level 0', () => {
  const lot = createParkingLot([level(0, 0, 1), level(0, 1, 0)]);
  const t = lot.park('C', 'car', 0);
  assert.deepEqual({ level: t.level, size: t.size }, { level: 1, size: 'compact' });
});

test('a truck only fits a large spot', () => {
  const lot = createParkingLot([level(3, 3, 0)]);
  assert.throws(() => lot.park('T', 'truck', 0), LotFullError);
});

test('leaving frees the spot and returns a receipt', () => {
  const lot = createParkingLot([level(0, 1, 0)]);
  const t = lot.park('A', 'car', 10);
  assert.throws(() => lot.park('B', 'car', 11), LotFullError);
  const r = lot.leave(t.id, 70);
  assert.equal(r.ticket.id, t.id);
  assert.equal(r.minutes, 60);
  assert.equal(r.fee, 0);
  assert.equal(lot.park('B', 'car', 71).spot, 0);
});

test('a plate that is parked cannot park again', () => {
  const lot = createParkingLot([level(0, 2, 0)]);
  lot.park('A', 'car', 0);
  assert.throws(() => lot.park('A', 'car', 1), ParkingError);
});

test('available counts free spots of a size on every level', () => {
  const lot = createParkingLot([level(1, 2, 0), level(0, 3, 1)]);
  assert.equal(lot.available('compact'), 5);
  lot.park('A', 'car', 0);
  assert.equal(lot.available('compact'), 4);
  assert.equal(lot.available('large'), 1);
});
