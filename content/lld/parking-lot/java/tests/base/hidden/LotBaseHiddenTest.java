import org.junit.jupiter.api.Test;

import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

class LotBaseHiddenTest {
    static LevelSpec level(int small, int compact, int large) {
        return new LevelSpec(small, compact, large);
    }

    @Test
    void motorcycleFallsBackSmallCompactLargeAcrossLevels() {
        ParkingLot lot = new Lot(List.of(level(1, 1, 1), level(1, 0, 0)));
        List<String> got = new ArrayList<>();
        for (String p : List.of("M1", "M2", "M3", "M4")) {
            Ticket t = lot.park(p, VehicleType.MOTORCYCLE, 0);
            got.add(t.level() + ":" + t.size());
        }
        assertEquals(List.of("0:SMALL", "1:SMALL", "0:COMPACT", "0:LARGE"), got);
        assertThrows(LotFullException.class, () -> lot.park("M5", VehicleType.MOTORCYCLE, 0));
    }

    @Test
    void lowestNumberedFreeSpotIsReused() {
        ParkingLot lot = new Lot(List.of(level(0, 3, 0)));
        Ticket a = lot.park("A", VehicleType.CAR, 0);
        Ticket b = lot.park("B", VehicleType.CAR, 0);
        lot.park("C", VehicleType.CAR, 0);
        lot.leave(b.id(), 5);
        lot.leave(a.id(), 5);
        assertEquals(0, lot.park("D", VehicleType.CAR, 6).spot());
        assertEquals(1, lot.park("E", VehicleType.CAR, 6).spot());
    }

    @Test
    void ticketsAreUnique() {
        ParkingLot lot = new Lot(List.of(level(5, 5, 5)));
        Set<String> ids = new HashSet<>();
        for (String p : List.of("A", "B", "C", "D")) ids.add(lot.park(p, VehicleType.CAR, 0).id());
        assertEquals(4, ids.size());
    }

    @Test
    void unknownOrUsedTicketIsRefused() {
        ParkingLot lot = new Lot(List.of(level(0, 1, 0)));
        Ticket t = lot.park("A", VehicleType.CAR, 0);
        assertThrows(ParkingException.class, () -> lot.leave("nope", 1));
        lot.leave(t.id(), 1);
        assertThrows(ParkingException.class, () -> lot.leave(t.id(), 2));
    }

    @Test
    void leavingBeforeParkingIsRefusedAndKeepsCarParked() {
        ParkingLot lot = new Lot(List.of(level(0, 1, 0)));
        Ticket t = lot.park("A", VehicleType.CAR, 100);
        assertThrows(ParkingException.class, () -> lot.leave(t.id(), 99));
        assertEquals(0, lot.available(SpotSize.COMPACT));
        assertEquals(0, lot.leave(t.id(), 100).minutes());
    }

    @Test
    void plateCanParkAgainAfterLeaving() {
        ParkingLot lot = new Lot(List.of(level(0, 1, 0)));
        lot.leave(lot.park("A", VehicleType.CAR, 0).id(), 1);
        assertEquals("A", lot.park("A", VehicleType.CAR, 2).plate());
    }

    @Test
    void lotWithNoLevelsIsFull() {
        ParkingLot lot = new Lot(List.of());
        assertThrows(LotFullException.class, () -> lot.park("A", VehicleType.CAR, 0));
    }

    @Test
    void lotFullIsAParkingException() {
        ParkingLot lot = new Lot(List.of(level(0, 0, 0)));
        ParkingException e = assertThrows(ParkingException.class, () -> lot.park("A", VehicleType.MOTORCYCLE, 0));
        assertInstanceOf(LotFullException.class, e);
    }
}
