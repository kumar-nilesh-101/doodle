import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class LotEvHiddenTest {
    @Test
    void plainCarTakesLargeSpotBeforeCompactChargerSpot() {
        ParkingLot lot = new Lot(List.of(new LevelSpec(0, 1, 1, 1, 0)));
        assertEquals(SpotSize.LARGE, lot.park("A", VehicleType.CAR, 0).size());
        Ticket u = lot.park("B", VehicleType.CAR, 0);
        assertEquals(SpotSize.COMPACT, u.size());
        assertEquals(0, u.spot());
        assertThrows(LotFullException.class, () -> lot.park("C", VehicleType.CAR, 0));
    }

    @Test
    void plainCarPrefersNoChargerOnHigherLevel() {
        ParkingLot lot = new Lot(List.of(new LevelSpec(0, 1, 0, 1, 0), new LevelSpec(0, 1, 0)));
        assertEquals(1, lot.park("A", VehicleType.CAR, 0).level());
    }

    @Test
    void trucksChargeInLargeChargerSpots() {
        ParkingLot lot = new Lot(List.of(new LevelSpec(0, 2, 2, 2, 1)));
        Ticket t = lot.parkWithCharger("T", VehicleType.TRUCK, 0);
        assertEquals(SpotSize.LARGE, t.size());
        assertEquals(1, t.spot());
        assertThrows(NoChargerException.class, () -> lot.parkWithCharger("T2", VehicleType.TRUCK, 0));
    }

    @Test
    void motorcycleChargingTakesSmallestChargerSize() {
        ParkingLot lot = new Lot(List.of(new LevelSpec(2, 1, 1, 1, 1)));
        assertEquals(SpotSize.COMPACT, lot.parkWithCharger("M", VehicleType.MOTORCYCLE, 0).size());
        assertEquals(SpotSize.LARGE, lot.parkWithCharger("M2", VehicleType.MOTORCYCLE, 0).size());
    }

    @Test
    void freedChargerSpotCanBeUsedAgain() {
        ParkingLot lot = new Lot(List.of(new LevelSpec(0, 1, 0, 1, 0)));
        Ticket t = lot.parkWithCharger("EV", VehicleType.CAR, 0);
        lot.leave(t.id(), 30);
        assertEquals(0, lot.parkWithCharger("EV2", VehicleType.CAR, 31).spot());
    }

    @Test
    void levelsWithoutChargerCountsHaveNoChargers() {
        ParkingLot lot = new Lot(List.of(new LevelSpec(1, 1, 1)));
        assertThrows(NoChargerException.class, () -> lot.parkWithCharger("EV", VehicleType.CAR, 0));
    }

    @Test
    void chargingStaysArePricedLikeAnyOther() {
        ParkingLot lot = new Lot(List.of(new LevelSpec(0, 1, 0, 1, 0)));
        lot.setHourlyRate(VehicleType.CAR, 150);
        Ticket t = lot.parkWithCharger("EV", VehicleType.CAR, 0);
        assertEquals(300, lot.leave(t.id(), 100).fee());
    }

    @Test
    void availableCountsChargerSpotsToo() {
        ParkingLot lot = new Lot(List.of(new LevelSpec(0, 3, 0, 1, 0)));
        lot.parkWithCharger("EV", VehicleType.CAR, 0);
        assertEquals(2, lot.available(SpotSize.COMPACT));
    }
}
