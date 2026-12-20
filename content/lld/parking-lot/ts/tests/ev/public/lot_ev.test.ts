import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createParkingLot } from './lot.ts';
import { NoChargerError } from './parking.ts';

test('charger spots are the last spots of their size', () => {
  const lot = createParkingLot([{ small: 0, compact: 3, large: 0, evCompact: 1 }]);
  const t = lot.parkWithCharger('EV', 'car', 0);
  assert.deepEqual({ size: t.size, spot: t.spot }, { size: 'compact', spot: 2 });
});

test('plain parking leaves charger spots for last', () => {
  const lot = createParkingLot([{ small: 0, compact: 2, large: 0, evCompact: 1 }]);
  assert.equal(lot.park('A', 'car', 0).spot, 0);
  assert.equal(lot.park('B', 'car', 0).spot, 1);
});

test('with no free charger spot, parkWithCharger fails', () => {
  const lot = createParkingLot([{ small: 0, compact: 2, large: 0, evCompact: 1 }]);
  lot.parkWithCharger('EV1', 'car', 0);
  assert.throws(() => lot.parkWithCharger('EV2', 'car', 0), NoChargerError);
  assert.equal(lot.park('B', 'car', 0).spot, 0);
});
