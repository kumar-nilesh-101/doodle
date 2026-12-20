import { LotFullError, NoChargerError, ParkingError, type LevelSpec, type ParkingLot, type Receipt, type SpotSize, type Ticket, type VehicleType } from './parking.ts';

const SIZES: SpotSize[] = ['small', 'compact', 'large'];

/** What fits where, smallest first. One table: a new vehicle type is one line. */
const FITS: Record<VehicleType, SpotSize[]> = {
  motorcycle: ['small', 'compact', 'large'],
  car: ['compact', 'large'],
  truck: ['large'],
};

/** Free spot numbers, lowest first. Levels are small, so a sorted array is plenty. */
class FreeSpots {
  private spots: number[];
  constructor(spots: number[]) {
    this.spots = spots;
  }
  get size() {
    return this.spots.length;
  }
  take(): number | undefined {
    return this.spots.shift();
  }
  give(spot: number) {
    const i = this.spots.findIndex((s) => s > spot);
    this.spots.splice(i < 0 ? this.spots.length : i, 0, spot);
  }
}

class Level {
  /** free[size][0] = spots without a charger, free[size][1] = with one. */
  readonly free: Record<SpotSize, [FreeSpots, FreeSpots]>;
  private readonly chargers: Record<SpotSize, Set<number>>;

  constructor(spec: LevelSpec) {
    const ev: Record<SpotSize, number> = { small: 0, compact: spec.evCompact ?? 0, large: spec.evLarge ?? 0 };
    this.free = {} as Level['free'];
    this.chargers = {} as Level['chargers'];
    for (const size of SIZES) {
      const total = spec[size];
      const plain = Array.from({ length: Math.max(0, total - ev[size]) }, (_, i) => i);
      const withCharger = Array.from({ length: Math.min(total, ev[size]) }, (_, i) => total - ev[size] + i);
      this.free[size] = [new FreeSpots(plain), new FreeSpots(withCharger)];
      this.chargers[size] = new Set(withCharger);
    }
  }

  take(size: SpotSize, charger: boolean): number | undefined {
    return this.free[size][charger ? 1 : 0].take();
  }

  give(size: SpotSize, spot: number) {
    this.free[size][this.chargers[size].has(spot) ? 1 : 0].give(spot);
  }
}

/** Pricing on its own: a new rule (daily cap, weekend rate) changes this class only. */
class HourlyPricing {
  private rates = new Map<VehicleType, number>();
  setRate(type: VehicleType, cents: number) {
    this.rates.set(type, cents);
  }
  fee(type: VehicleType, minutes: number): number {
    if (minutes < 15) return 0;
    return Math.ceil(minutes / 60) * (this.rates.get(type) ?? 0);
  }
}

export function createParkingLot(levels: LevelSpec[]): ParkingLot {
  return new Lot(levels);
}

class Lot implements ParkingLot {
  private readonly levels: Level[];
  private readonly tickets = new Map<string, Ticket>();
  private readonly parked = new Set<string>();
  private readonly pricing = new HourlyPricing();
  private nextId = 1;

  constructor(levels: LevelSpec[]) {
    this.levels = levels.map((l) => new Level(l));
  }

  park(plate: string, type: VehicleType, at: number): Ticket {
    this.checkPlate(plate);
    const found = this.find(type, false) ?? this.find(type, true);
    if (!found) throw new LotFullError(`No spot for a ${type}`);
    return this.issue(plate, type, at, found);
  }

  parkWithCharger(plate: string, type: VehicleType, at: number): Ticket {
    this.checkPlate(plate);
    const found = this.find(type, true);
    if (!found) throw new NoChargerError(`No charger spot for a ${type}`);
    return this.issue(plate, type, at, found);
  }

  leave(ticketId: string, at: number): Receipt {
    const ticket = this.tickets.get(ticketId);
    if (!ticket) throw new ParkingError(`Unknown ticket ${ticketId}`);
    if (at < ticket.at) throw new ParkingError('Leaving before parking');
    this.tickets.delete(ticketId);
    this.parked.delete(ticket.plate);
    this.levels[ticket.level].give(ticket.size, ticket.spot);
    const minutes = at - ticket.at;
    return { ticket, minutes, fee: this.pricing.fee(ticket.type, minutes) };
  }

  available(size: SpotSize): number {
    return this.levels.reduce((n, l) => n + l.free[size][0].size + l.free[size][1].size, 0);
  }

  setHourlyRate(type: VehicleType, cents: number): void {
    this.pricing.setRate(type, cents);
  }

  private checkPlate(plate: string) {
    if (this.parked.has(plate)) throw new ParkingError(`${plate} is already parked`);
  }

  /** Size first (smallest that fits), then level, then the lowest spot. */
  private find(type: VehicleType, charger: boolean) {
    for (const size of FITS[type]) {
      for (let level = 0; level < this.levels.length; level++) {
        const spot = this.levels[level].take(size, charger);
        if (spot !== undefined) return { level, size, spot };
      }
    }
    return null;
  }

  private issue(plate: string, type: VehicleType, at: number, where: { level: number; size: SpotSize; spot: number }): Ticket {
    const ticket: Ticket = { id: `T${this.nextId++}`, plate, type, at, ...where };
    this.tickets.set(ticket.id, ticket);
    this.parked.add(plate);
    return ticket;
  }
}
