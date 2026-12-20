// Given: the types and the interface. Implement ParkingLot in lot.ts.

export type VehicleType = 'motorcycle' | 'car' | 'truck';
export type SpotSize = 'small' | 'compact' | 'large';

/** How many spots of each size one level has. */
export interface LevelSpec {
  small: number;
  compact: number;
  large: number;
}

export interface Ticket {
  id: string;
  plate: string;
  type: VehicleType;
  level: number;
  size: SpotSize;
  /** Spot number within its level and size, from 0. */
  spot: number;
  /** Minute the vehicle parked. */
  at: number;
}

export interface Receipt {
  ticket: Ticket;
  minutes: number;
  /** In cents. */
  fee: number;
}

export interface ParkingLot {
  park(plate: string, type: VehicleType, at: number): Ticket;
  leave(ticketId: string, at: number): Receipt;
  available(size: SpotSize): number;
  /** Cents per started hour for this vehicle type (0 until set). */
  setHourlyRate(type: VehicleType, cents: number): void;
}

/** Anything the lot refuses: duplicate plate, unknown ticket, leaving before parking. */
export class ParkingError extends Error {}
export class LotFullError extends ParkingError {}
