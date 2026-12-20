import java.util.List;

public class Lot implements ParkingLot {
    public Lot(List<LevelSpec> levels) {
        // TODO
    }

    @Override
    public Ticket park(String plate, VehicleType type, long at) {
        throw new UnsupportedOperationException("TODO");
    }

    @Override
    public Receipt leave(String ticketId, long at) {
        throw new UnsupportedOperationException("TODO");
    }

    @Override
    public int available(SpotSize size) {
        throw new UnsupportedOperationException("TODO");
    }
}
