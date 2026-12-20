## Approach

Keep **one sorted set of free spot numbers per (level, size)**, split into spots with and without
a charger. Parking is a search over three small loops in a fixed order; nothing scans every spot.

```
ParkingLot
 ├─ levels: Level[]
 │    └─ free[size][charger?]: sorted set of spot numbers
 ├─ tickets: Map<ticketId, Ticket>
 ├─ parked: Set<plate>
 └─ pricing: Pricing        (strategy: rates per vehicle type)
```

### park(plate, type, at)

1. Reject a plate that's already in `parked`.
2. For each size the type fits, **smallest first**; for each level in order; take the lowest free
   spot **without** a charger. The first hit wins.
3. Only if that found nothing, run the same loops over spots **with** a charger.
4. Nothing anywhere → lot full.

`parkWithCharger` runs step 3 alone and fails with "no charger".

Why "size, then level": the brief says a car takes a compact spot on level 2 before a large spot
on level 0. Loop order encodes the rule; get it wrong and the tests on two levels catch it.

### leave(ticketId, at)

Look up and remove the ticket, put the spot number back into its free set, compute the fee.

### Pricing

```
minutes = leaveAt - parkedAt
fee = minutes < 15 ? 0 : ceil(minutes / 60) × rate[type]
```

`ceil(m / 60)` in integer math is `(m + 59) / 60`. Keep pricing in its own class: weekend rates,
a daily cap or monthly passes then change one class.

### Things interviewers push on

- **Concurrency.** Two gates calling `park` at once can take the same spot. Simplest correct
  answer: one lock around the search-and-take (it's microseconds). Finer: a lock per level, taken
  in level order.
- **Extensibility.** Fit rules in one table (`type → sizes`), pricing as a strategy, charger as a
  spot attribute. A new vehicle type or rule is one change.
- **Display boards.** "Show free spots per level" falls out of the free sets' sizes.
