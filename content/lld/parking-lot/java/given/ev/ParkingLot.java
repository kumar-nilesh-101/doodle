public interface ParkingLot {
    /** @throws LotFullException when nothing fits; ParkingException when the plate is already parked */
    Ticket park(String plate, VehicleType type, long at);

    /** @throws ParkingException for an unknown or used ticket, or leaving before parking */
    Receipt leave(String ticketId, long at);

    int available(SpotSize size);

    /** Cents per started hour for this vehicle type (0 until set). */
    void setHourlyRate(VehicleType type, long cents);

    /** Parks in a spot with a charger only. @throws NoChargerException when none fits */
    Ticket parkWithCharger(String plate, VehicleType type, long at);
}
