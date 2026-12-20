import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createParkingLot } from './lot.ts';
import { LotFullError, NoChargerError } from './parking.ts';

test('a plain car takes a large spot before a compact charger spot', () => {
  const lot = createParkingLot([{ small: 0, compact: 1, large: 1, evCompact: 1 }]);
  const t = lot.park('A', 'car', 0);
  assert.equal(t.size, 'large');
  const u = lot.park('B', 'car', 0);
  assert.deepEqual({ size: u.size, spot: u.spot }, { size: 'compact', spot: 0 });
  assert.throws(() => lot.park('C', 'car', 0), LotFullError);
});

test('a plain car prefers no charger on a higher level', () => {
  const lot = createParkingLot([
    { small: 0, compact: 1, large: 0, evCompact: 1 },
    { small: 0, compact: 1, large: 0 },
  ]);
  assert.equal(lot.park('A', 'car', 0).level, 1);
});

test('trucks charge in large charger spots', () => {
  const lot = createParkingLot([{ small: 0, compact: 2, large: 2, evCompact: 2, evLarge: 1 }]);
  const t = lot.parkWithCharger('T', 'truck', 0);
  assert.deepEqual({ size: t.size, spot: t.spot }, { size: 'large', spot: 1 });
  assert.throws(() => lot.parkWithCharger('T2', 'truck', 0), NoChargerError);
});

test('a motorcycle charging takes the smallest charger size', () => {
  const lot = createParkingLot([{ small: 2, compact: 1, large: 1, evCompact: 1, evLarge: 1 }]);
  assert.equal(lot.parkWithCharger('M', 'motorcycle', 0).size, 'compact');
  assert.equal(lot.parkWithCharger('M2', 'motorcycle', 0).size, 'large');
});

test('a freed charger spot can be used again', () => {
  const lot = createParkingLot([{ small: 0, compact: 1, large: 0, evCompact: 1 }]);
  const t = lot.parkWithCharger('EV', 'car', 0);
  lot.leave(t.id, 30);
  assert.equal(lot.parkWithCharger('EV2', 'car', 31).spot, 0);
});

test('levels without charger counts have no chargers', () => {
  const lot = createParkingLot([{ small: 1, compact: 1, large: 1 }]);
  assert.throws(() => lot.parkWithCharger('EV', 'car', 0), NoChargerError);
});

test('charging stays are priced like any other', () => {
  const lot = createParkingLot([{ small: 0, compact: 1, large: 0, evCompact: 1 }]);
  lot.setHourlyRate('car', 150);
  const t = lot.parkWithCharger('EV', 'car', 0);
  assert.equal(lot.leave(t.id, 100).fee, 300);
});

test('available counts charger spots too', () => {
  const lot = createParkingLot([{ small: 0, compact: 3, large: 0, evCompact: 1 }]);
  lot.parkWithCharger('EV', 'car', 0);
  assert.equal(lot.available('compact'), 2);
});
