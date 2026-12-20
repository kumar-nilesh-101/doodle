package parking

import (
	"fmt"
	"sort"
	"sync"
)

// What fits where, smallest first. One table: a new vehicle type is one line.
var fits = map[VehicleType][]SpotSize{
	Motorcycle: {Small, Compact, Large},
	Car:        {Compact, Large},
	Truck:      {Large},
}

// freeSpots keeps free spot numbers sorted, lowest first.
type freeSpots []int

func (f *freeSpots) take() (int, bool) {
	if len(*f) == 0 {
		return 0, false
	}
	s := (*f)[0]
	*f = (*f)[1:]
	return s, true
}

func (f *freeSpots) give(spot int) {
	i := sort.SearchInts(*f, spot)
	*f = append(*f, 0)
	copy((*f)[i+1:], (*f)[i:])
	(*f)[i] = spot
}

// level holds free spots per size, split into without ([0]) and with ([1]) a charger.
type level struct {
	free         [3][2]freeSpots
	firstCharger [3]int
}

func newLevel(spec LevelSpec) *level {
	l := &level{}
	add := func(size SpotSize, total, chargers int) {
		first := max(0, total-chargers)
		for i := 0; i < total; i++ {
			if i < first {
				l.free[size][0] = append(l.free[size][0], i)
			} else {
				l.free[size][1] = append(l.free[size][1], i)
			}
		}
		l.firstCharger[size] = first
	}
	add(Small, spec.Small, 0)
	add(Compact, spec.Compact, spec.EVCompact)
	add(Large, spec.Large, spec.EVLarge)
	return l
}

func (l *level) take(size SpotSize, charger bool) (int, bool) {
	return l.free[size][b2i(charger)].take()
}

func (l *level) give(size SpotSize, spot int) {
	l.free[size][b2i(spot >= l.firstCharger[size])].give(spot)
}

func b2i(b bool) int {
	if b {
		return 1
	}
	return 0
}

// hourlyPricing on its own: a new rule (daily cap, weekend rate) changes this type only.
type hourlyPricing struct {
	rates map[VehicleType]int64
}

func (p *hourlyPricing) fee(t VehicleType, minutes int64) int64 {
	if minutes < 15 {
		return 0
	}
	return (minutes + 59) / 60 * p.rates[t]
}

type lot struct {
	mu      sync.Mutex
	levels  []*level
	tickets map[string]Ticket
	parked  map[string]bool
	pricing hourlyPricing
	nextID  int
}

func NewLot(levels []LevelSpec) ParkingLot {
	l := &lot{tickets: map[string]Ticket{}, parked: map[string]bool{}, pricing: hourlyPricing{rates: map[VehicleType]int64{}}, nextID: 1}
	for _, spec := range levels {
		l.levels = append(l.levels, newLevel(spec))
	}
	return l
}

func (l *lot) Park(plate string, t VehicleType, at int64) (Ticket, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.parked[plate] {
		return Ticket{}, ErrAlreadyParked
	}
	where, ok := l.find(t, false)
	if !ok {
		where, ok = l.find(t, true)
	}
	if !ok {
		return Ticket{}, fmt.Errorf("no spot for a %v: %w", t, ErrLotFull)
	}
	return l.issue(plate, t, at, where), nil
}

func (l *lot) ParkWithCharger(plate string, t VehicleType, at int64) (Ticket, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.parked[plate] {
		return Ticket{}, ErrAlreadyParked
	}
	where, ok := l.find(t, true)
	if !ok {
		return Ticket{}, fmt.Errorf("no charger spot for a %v: %w", t, ErrNoCharger)
	}
	return l.issue(plate, t, at, where), nil
}

func (l *lot) Leave(ticketID string, at int64) (Receipt, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	t, ok := l.tickets[ticketID]
	if !ok {
		return Receipt{}, ErrUnknownTicket
	}
	if at < t.At {
		return Receipt{}, ErrBadTime
	}
	delete(l.tickets, ticketID)
	delete(l.parked, t.Plate)
	l.levels[t.Level].give(t.Size, t.Spot)
	minutes := at - t.At
	return Receipt{Ticket: t, Minutes: minutes, Fee: l.pricing.fee(t.Type, minutes)}, nil
}

func (l *lot) Available(size SpotSize) int {
	l.mu.Lock()
	defer l.mu.Unlock()
	n := 0
	for _, lv := range l.levels {
		n += len(lv.free[size][0]) + len(lv.free[size][1])
	}
	return n
}

func (l *lot) SetHourlyRate(t VehicleType, cents int64) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.pricing.rates[t] = cents
}

type place struct {
	level int
	size  SpotSize
	spot  int
}

// find searches size first (smallest that fits), then level, then the lowest spot.
func (l *lot) find(t VehicleType, charger bool) (place, bool) {
	for _, size := range fits[t] {
		for i, lv := range l.levels {
			if spot, ok := lv.take(size, charger); ok {
				return place{i, size, spot}, true
			}
		}
	}
	return place{}, false
}

func (l *lot) issue(plate string, t VehicleType, at int64, p place) Ticket {
	tk := Ticket{ID: fmt.Sprintf("T%d", l.nextID), Plate: plate, Type: t, Level: p.level, Size: p.size, Spot: p.spot, At: at}
	l.nextID++
	l.tickets[tk.ID] = tk
	l.parked[plate] = true
	return tk
}
