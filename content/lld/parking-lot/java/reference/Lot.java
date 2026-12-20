import java.util.*;

public class Lot implements ParkingLot {
    /** What fits where, smallest first. One table: a new vehicle type is one line. */
    private static final Map<VehicleType, List<SpotSize>> FITS = Map.of(
            VehicleType.MOTORCYCLE, List.of(SpotSize.SMALL, SpotSize.COMPACT, SpotSize.LARGE),
            VehicleType.CAR, List.of(SpotSize.COMPACT, SpotSize.LARGE),
            VehicleType.TRUCK, List.of(SpotSize.LARGE));

    /** One level: free spot numbers per size, split into without (0) and with (1) a charger. */
    private static final class Level {
        private final Map<SpotSize, List<TreeSet<Integer>>> free = new EnumMap<>(SpotSize.class);
        private final Map<SpotSize, Integer> firstCharger = new EnumMap<>(SpotSize.class);

        Level(LevelSpec spec) {
            add(SpotSize.SMALL, spec.small(), 0);
            add(SpotSize.COMPACT, spec.compact(), spec.evCompact());
            add(SpotSize.LARGE, spec.large(), spec.evLarge());
        }

        private void add(SpotSize size, int total, int chargers) {
            int first = Math.max(0, total - chargers);
            TreeSet<Integer> plain = new TreeSet<>();
            TreeSet<Integer> withCharger = new TreeSet<>();
            for (int i = 0; i < total; i++) (i < first ? plain : withCharger).add(i);
            free.put(size, List.of(plain, withCharger));
            firstCharger.put(size, first);
        }

        Integer take(SpotSize size, boolean charger) {
            return free.get(size).get(charger ? 1 : 0).pollFirst();
        }

        void give(SpotSize size, int spot) {
            free.get(size).get(spot >= firstCharger.get(size) ? 1 : 0).add(spot);
        }

        int available(SpotSize size) {
            return free.get(size).get(0).size() + free.get(size).get(1).size();
        }
    }

    /** Pricing on its own: a new rule (daily cap, weekend rate) changes this class only. */
    private static final class HourlyPricing {
        private final Map<VehicleType, Long> rates = new EnumMap<>(VehicleType.class);

        void setRate(VehicleType type, long cents) {
            rates.put(type, cents);
        }

        long fee(VehicleType type, long minutes) {
            if (minutes < 15) return 0;
            long hours = (minutes + 59) / 60;
            return hours * rates.getOrDefault(type, 0L);
        }
    }

    private record Spot(int level, SpotSize size, int spot) {}

    private final List<Level> levels = new ArrayList<>();
    private final Map<String, Ticket> tickets = new HashMap<>();
    private final Set<String> parked = new HashSet<>();
    private final HourlyPricing pricing = new HourlyPricing();
    private int nextId = 1;

    public Lot(List<LevelSpec> levels) {
        for (LevelSpec spec : levels) this.levels.add(new Level(spec));
    }

    @Override
    public synchronized Ticket park(String plate, VehicleType type, long at) {
        checkPlate(plate);
        Spot spot = find(type, false);
        if (spot == null) spot = find(type, true);
        if (spot == null) throw new LotFullException("No spot for a " + type);
        return issue(plate, type, at, spot);
    }

    @Override
    public synchronized Ticket parkWithCharger(String plate, VehicleType type, long at) {
        checkPlate(plate);
        Spot spot = find(type, true);
        if (spot == null) throw new NoChargerException("No charger spot for a " + type);
        return issue(plate, type, at, spot);
    }

    @Override
    public synchronized Receipt leave(String ticketId, long at) {
        Ticket t = tickets.get(ticketId);
        if (t == null) throw new ParkingException("Unknown ticket " + ticketId);
        if (at < t.at()) throw new ParkingException("Leaving before parking");
        tickets.remove(ticketId);
        parked.remove(t.plate());
        levels.get(t.level()).give(t.size(), t.spot());
        long minutes = at - t.at();
        return new Receipt(t, minutes, pricing.fee(t.type(), minutes));
    }

    @Override
    public synchronized int available(SpotSize size) {
        int n = 0;
        for (Level l : levels) n += l.available(size);
        return n;
    }

    @Override
    public synchronized void setHourlyRate(VehicleType type, long cents) {
        pricing.setRate(type, cents);
    }

    private void checkPlate(String plate) {
        if (parked.contains(plate)) throw new ParkingException(plate + " is already parked");
    }

    /** Size first (smallest that fits), then level, then the lowest spot. */
    private Spot find(VehicleType type, boolean charger) {
        for (SpotSize size : FITS.get(type)) {
            for (int i = 0; i < levels.size(); i++) {
                Integer spot = levels.get(i).take(size, charger);
                if (spot != null) return new Spot(i, size, spot);
            }
        }
        return null;
    }

    private Ticket issue(String plate, VehicleType type, long at, Spot s) {
        Ticket t = new Ticket("T" + nextId++, plate, type, s.level(), s.size(), s.spot(), at);
        tickets.put(t.id(), t);
        parked.add(plate);
        return t;
    }
}
