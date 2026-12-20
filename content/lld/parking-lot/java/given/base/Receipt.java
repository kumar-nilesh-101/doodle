/** @param fee in cents */
public record Receipt(Ticket ticket, long minutes, long fee) {}
