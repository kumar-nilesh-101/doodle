/**
 * How many spots of each size one level has. Of the compact spots, the last {@code evCompact}
 * have chargers; of the large spots, the last {@code evLarge}.
 */
public record LevelSpec(int small, int compact, int large, int evCompact, int evLarge) {
    public LevelSpec(int small, int compact, int large) {
        this(small, compact, large, 0, 0);
    }
}
