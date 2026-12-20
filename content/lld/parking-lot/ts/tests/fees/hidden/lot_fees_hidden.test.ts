import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createParkingLot } from './lot.ts';

const lot1 = () => createParkingLot([{ small: 2, compact: 2, large: 2 }]);

test('the rate at leaving time applies', () => {
  const lot = lot1();
  lot.setHourlyRate('car', 100);
  const t = lot.park('A', 'car', 0);
  lot.setHourlyRate('car', 300);
  assert.equal(lot.leave(t.id, 30).fee, 300);
});

test('hour boundaries', () => {
  const lot = lot1();
  lot.setHourlyRate('car', 10);
  const fee = (plate: string, minutes: number) => lot.leave(lot.park(plate, 'car', 1000).id, 1000 + minutes).fee;
  assert.deepEqual([fee('a', 0), fee('b', 14), fee('c', 59), fee('d', 120), fee('e', 121), fee('f', 1440)], [0, 0, 10, 20, 30, 240]);
});

test('setting one type leaves the others free', () => {
  const lot = lot1();
  lot.setHourlyRate('truck', 900);
  assert.equal(lot.leave(lot.park('C', 'car', 0).id, 600).fee, 0);
});

test('the receipt still reports minutes and the ticket', () => {
  const lot = lot1();
  lot.setHourlyRate('car', 50);
  const t = lot.park('A', 'car', 5);
  const r = lot.leave(t.id, 125);
  assert.equal(r.minutes, 120);
  assert.equal(r.fee, 100);
  assert.equal(r.ticket.plate, 'A');
});
