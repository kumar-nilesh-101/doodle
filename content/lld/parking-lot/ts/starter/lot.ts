import { LotFullError, ParkingError, type LevelSpec, type ParkingLot, type Receipt, type SpotSize, type Ticket, type VehicleType } from './parking.ts';

export function createParkingLot(levels: LevelSpec[]): ParkingLot {
  return new Lot(levels);
}

class Lot implements ParkingLot {
  constructor(levels: LevelSpec[]) {
    // TODO
  }

  park(plate: string, type: VehicleType, at: number): Ticket {
    throw new Error('TODO');
  }

  leave(ticketId: string, at: number): Receipt {
    throw new Error('TODO');
  }

  available(size: SpotSize): number {
    throw new Error('TODO');
  }
}
