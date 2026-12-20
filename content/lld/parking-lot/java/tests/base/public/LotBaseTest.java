import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class LotBaseTest {
    static LevelSpec level(int small, int compact, int large) {
        return new LevelSpec(small, compact, large);
    }

    @Test
    void carGetsFirstCompactSpotOnLevel0() {
        ParkingLot lot = new Lot(List.of(level(1, 2, 1)));
        Ticket t = lot.park("CAR-1", VehicleType.CAR, 0);
        assertEquals(0, t.level());
        assertEquals(SpotSize.COMPACT, t.size());
        assertEquals(0, t.spot());
        assertEquals("CAR-1", t.plate());
    }

    @Test
    void eachVehicleTakesSmallestSizeItFits() {
        ParkingLot lot = new Lot(List.of(level(1, 1, 1)));
        assertEquals(SpotSize.SMALL, lot.park("M", VehicleType.MOTORCYCLE, 0).size());
        assertEquals(SpotSize.COMPACT, lot.park("C", VehicleType.CAR, 0).size());
        assertEquals(SpotSize.LARGE, lot.park("T", VehicleType.TRUCK, 0).size());
    }

    @Test
    void smallerSizeOnHigherLevelBeatsBiggerSizeOnLevel0() {
        ParkingLot lot = new Lot(List.of(level(0, 0, 1), level(0, 1, 0)));
        Ticket t = lot.park("C", VehicleType.CAR, 0);
        assertEquals(1, t.level());
        assertEquals(SpotSize.COMPACT, t.size());
    }

    @Test
    void truckOnlyFitsLargeSpot() {
        ParkingLot lot = new Lot(List.of(level(3, 3, 0)));
        assertThrows(LotFullException.class, () -> lot.park("T", VehicleType.TRUCK, 0));
    }

    @Test
    void leavingFreesSpotAndReturnsReceipt() {
        ParkingLot lot = new Lot(List.of(level(0, 1, 0)));
        Ticket t = lot.park("A", VehicleType.CAR, 10);
        assertThrows(LotFullException.class, () -> lot.park("B", VehicleType.CAR, 11));
        Receipt r = lot.leave(t.id(), 70);
        assertEquals(t.id(), r.ticket().id());
        assertEquals(60, r.minutes());
        assertEquals(0, r.fee());
        assertEquals(0, lot.park("B", VehicleType.CAR, 71).spot());
    }

    @Test
    void parkedPlateCannotParkAgain() {
        ParkingLot lot = new Lot(List.of(level(0, 2, 0)));
        lot.park("A", VehicleType.CAR, 0);
        assertThrows(ParkingException.class, () -> lot.park("A", VehicleType.CAR, 1));
    }

    @Test
    void availableCountsFreeSpotsOnEveryLevel() {
        ParkingLot lot = new Lot(List.of(level(1, 2, 0), level(0, 3, 1)));
        assertEquals(5, lot.available(SpotSize.COMPACT));
        lot.park("A", VehicleType.CAR, 0);
        assertEquals(4, lot.available(SpotSize.COMPACT));
        assertEquals(1, lot.available(SpotSize.LARGE));
    }
}
