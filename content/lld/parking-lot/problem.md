---
id: parking-lot
title: Parking Lot
aka: [Multi-level parking garage]
difficulty: medium
minutes: 45
tags: [oop, strategy, state]
summary: Assign spots to vehicles across levels, then charge for the stay and add EV chargers.
asks:
  - Park a vehicle in the smallest spot it fits, lowest level first
  - Free the spot when it leaves
  - Then charge by the hour, then add EV charging spots
---
A parking garage has several **levels**. Each level has some **small**, **compact** and **large**
spots. Build the code that hands out spots and takes them back.

### Vehicles and spots

| Vehicle | Fits in |
|---|---|
| Motorcycle | small, compact, large |
| Car | compact, large |
| Truck | large |

### Rules

- `park(plate, type, at)` gives the vehicle a spot and returns a **ticket**. Pick the **smallest
  spot size that fits**. For that size, look at level 0 first, then level 1, and so on, and take
  the **lowest-numbered free spot** on that level. Only move to a bigger size when no spot of the
  smaller size is free on any level.
- Spots are numbered from 0 within each level and size: a level with 3 compact spots has compact
  spots 0, 1 and 2.
- If nothing fits, `park` fails with a **lot full** error.
- A plate that's already parked can't park again until it leaves.
- `leave(ticketId, at)` frees the spot and returns a **receipt** with the minutes stayed and the
  fee. There's no pricing yet, so the fee is 0. An unknown ticket (or one already used) fails, and
  so does leaving before the time you parked.
- `available(size)` says how many spots of that size are free across all levels.
- Times are whole minutes (think "minutes since the garage opened").

The interface, value types and errors are given (read-only). Write the implementation.
