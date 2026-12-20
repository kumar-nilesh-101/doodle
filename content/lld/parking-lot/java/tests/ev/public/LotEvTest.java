import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class LotEvTest {
    @Test
    void chargerSpotsAreTheLastSpotsOfTheirSize() {
        ParkingLot lot = new Lot(List.of(new LevelSpec(0, 3, 0, 1, 0)));
        Ticket t = lot.parkWithCharger("EV", VehicleType.CAR, 0);
        assertEquals(SpotSize.COMPACT, t.size());
        assertEquals(2, t.spot());
    }

    @Test
    void plainParkingLeavesChargerSpotsForLast() {
        ParkingLot lot = new Lot(List.of(new LevelSpec(0, 2, 0, 1, 0)));
        assertEquals(0, lot.park("A", VehicleType.CAR, 0).spot());
        assertEquals(1, lot.park("B", VehicleType.CAR, 0).spot());
    }

    @Test
    void withNoFreeChargerSpotParkWithChargerFails() {
        ParkingLot lot = new Lot(List.of(new LevelSpec(0, 2, 0, 1, 0)));
        lot.parkWithCharger("EV1", VehicleType.CAR, 0);
        assertThrows(NoChargerException.class, () -> lot.parkWithCharger("EV2", VehicleType.CAR, 0));
        assertEquals(0, lot.park("B", VehicleType.CAR, 0).spot());
    }
}
