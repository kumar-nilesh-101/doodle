/** Anything the lot refuses: duplicate plate, unknown ticket, leaving before parking. */
public class ParkingException extends RuntimeException {
    public ParkingException(String message) {
        super(message);
    }
}
