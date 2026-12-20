import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createParkingLot } from './lot.ts';
import { LotFullError, ParkingError } from './parking.ts';

const level = (small: number, compact: number, large: number) => ({ small, compact, large });

test('a motorcycle falls back small, then compact, then large, across levels', () => {
  const lot = createParkingLot([level(1, 1, 1), level(1, 0, 0)]);
  const got = ['M1', 'M2', 'M3', 'M4'].map((p) => {
    const t = lot.park(p, 'motorcycle', 0);
    return `${t.level}:${t.size}`;
  });
  assert.deepEqual(got, ['0:small', '1:small', '0:compact', '0:large']);
  assert.throws(() => lot.park('M5', 'motorcycle', 0), LotFullError);
});

test('the lowest-numbered free spot is reused', () => {
  const lot = createParkingLot([level(0, 3, 0)]);
  const a = lot.park('A', 'car', 0);
  const b = lot.park('B', 'car', 0);
  lot.park('C', 'car', 0);
  lot.leave(b.id, 5);
  lot.leave(a.id, 5);
  assert.equal(lot.park('D', 'car', 6).spot, 0);
  assert.equal(lot.park('E', 'car', 6).spot, 1);
});

test('tickets are unique', () => {
  const lot = createParkingLot([level(5, 5, 5)]);
  const ids = new Set(['A', 'B', 'C', 'D'].map((p) => lot.park(p, 'car', 0).id));
  assert.equal(ids.size, 4);
});

test('an unknown or used ticket is refused', () => {
  const lot = createParkingLot([level(0, 1, 0)]);
  const t = lot.park('A', 'car', 0);
  assert.throws(() => lot.leave('nope', 1), ParkingError);
  lot.leave(t.id, 1);
  assert.throws(() => lot.leave(t.id, 2), ParkingError);
});

test('leaving before parking is refused and keeps the car parked', () => {
  const lot = createParkingLot([level(0, 1, 0)]);
  const t = lot.park('A', 'car', 100);
  assert.throws(() => lot.leave(t.id, 99), ParkingError);
  assert.equal(lot.available('compact'), 0);
  assert.equal(lot.leave(t.id, 100).minutes, 0);
});

test('a plate can park again after it leaves', () => {
  const lot = createParkingLot([level(0, 1, 0)]);
  lot.leave(lot.park('A', 'car', 0).id, 1);
  assert.equal(lot.park('A', 'car', 2).plate, 'A');
});

test('a lot with no levels is full', () => {
  assert.throws(() => createParkingLot([]).park('A', 'car', 0), LotFullError);
});

test('a full lot is a LotFullError, which is a ParkingError', () => {
  const lot = createParkingLot([level(0, 0, 0)]);
  assert.throws(() => lot.park('A', 'motorcycle', 0), (e) => e instanceof LotFullError && e instanceof ParkingError);
});
