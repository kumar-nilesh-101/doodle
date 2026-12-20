/**
 * @param spot spot number within its level and size, from 0
 * @param at   minute the vehicle parked
 */
public record Ticket(String id, String plate, VehicleType type, int level, SpotSize size, int spot, long at) {}
