import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class LotFeesTest {
    static ParkingLot lot() {
        return new Lot(List.of(new LevelSpec(2, 2, 2)));
    }

    static long stay(ParkingLot lot, String plate, VehicleType type, long minutes) {
        return lot.leave(lot.park(plate, type, 0).id(), minutes).fee();
    }

    @Test
    void parkingIsFreeUntilARateIsSet() {
        assertEquals(0, stay(lot(), "A", VehicleType.CAR, 300));
    }

    @Test
    void everyStartedHourIsCharged() {
        ParkingLot lot = lot();
        lot.setHourlyRate(VehicleType.CAR, 200);
        assertEquals(200, stay(lot, "A", VehicleType.CAR, 60));
        assertEquals(400, stay(lot, "B", VehicleType.CAR, 61));
    }

    @Test
    void staysUnder15MinutesAreFree() {
        ParkingLot lot = lot();
        lot.setHourlyRate(VehicleType.CAR, 200);
        assertEquals(0, stay(lot, "A", VehicleType.CAR, 14));
        assertEquals(200, stay(lot, "B", VehicleType.CAR, 15));
    }

    @Test
    void ratesArePerVehicleType() {
        ParkingLot lot = lot();
        lot.setHourlyRate(VehicleType.MOTORCYCLE, 100);
        lot.setHourlyRate(VehicleType.TRUCK, 500);
        assertEquals(200, stay(lot, "M", VehicleType.MOTORCYCLE, 90));
        assertEquals(1000, stay(lot, "T", VehicleType.TRUCK, 90));
    }
}
