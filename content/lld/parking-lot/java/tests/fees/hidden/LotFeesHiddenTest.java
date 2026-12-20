import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class LotFeesHiddenTest {
    static ParkingLot lot() {
        return new Lot(List.of(new LevelSpec(2, 2, 2)));
    }

    @Test
    void rateAtLeavingTimeApplies() {
        ParkingLot lot = lot();
        lot.setHourlyRate(VehicleType.CAR, 100);
        Ticket t = lot.park("A", VehicleType.CAR, 0);
        lot.setHourlyRate(VehicleType.CAR, 300);
        assertEquals(300, lot.leave(t.id(), 30).fee());
    }

    @Test
    void hourBoundaries() {
        ParkingLot lot = lot();
        lot.setHourlyRate(VehicleType.CAR, 10);
        long[] minutes = {0, 14, 59, 120, 121, 1440};
        long[] fees = new long[minutes.length];
        for (int i = 0; i < minutes.length; i++) fees[i] = lot.leave(lot.park("P" + i, VehicleType.CAR, 1000).id(), 1000 + minutes[i]).fee();
        assertArrayEquals(new long[]{0, 0, 10, 20, 30, 240}, fees);
    }

    @Test
    void settingOneTypeLeavesOthersFree() {
        ParkingLot lot = lot();
        lot.setHourlyRate(VehicleType.TRUCK, 900);
        assertEquals(0, lot.leave(lot.park("C", VehicleType.CAR, 0).id(), 600).fee());
    }

    @Test
    void receiptStillReportsMinutesAndTicket() {
        ParkingLot lot = lot();
        lot.setHourlyRate(VehicleType.CAR, 50);
        Ticket t = lot.park("A", VehicleType.CAR, 5);
        Receipt r = lot.leave(t.id(), 125);
        assertEquals(120, r.minutes());
        assertEquals(100, r.fee());
        assertEquals("A", r.ticket().plate());
    }
}
