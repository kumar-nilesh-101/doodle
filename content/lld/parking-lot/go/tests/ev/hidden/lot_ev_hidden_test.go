package parking

import (
	"errors"
	"testing"
)

func TestEVHiddenPlainCarTakesLargeBeforeCompactCharger(t *testing.T) {
	lot := NewLot([]LevelSpec{{Compact: 1, Large: 1, EVCompact: 1}})
	if got := mustPark(t, lot, "A", Car, 0).Size; got != Large {
		t.Fatalf("got %v, want large", got)
	}
	if u := mustPark(t, lot, "B", Car, 0); u.Size != Compact || u.Spot != 0 {
		t.Fatalf("got %+v, want compact spot 0", u)
	}
	if _, err := lot.Park("C", Car, 0); !errors.Is(err, ErrLotFull) {
		t.Fatalf("got %v, want ErrLotFull", err)
	}
}

func TestEVHiddenPlainCarPrefersNoChargerOnHigherLevel(t *testing.T) {
	lot := NewLot([]LevelSpec{{Compact: 1, EVCompact: 1}, {Compact: 1}})
	if got := mustPark(t, lot, "A", Car, 0).Level; got != 1 {
		t.Fatalf("got level %d, want 1", got)
	}
}

func TestEVHiddenTrucksChargeInLargeChargerSpots(t *testing.T) {
	lot := NewLot([]LevelSpec{{Compact: 2, Large: 2, EVCompact: 2, EVLarge: 1}})
	if tk := mustCharge(t, lot, "T", Truck, 0); tk.Size != Large || tk.Spot != 1 {
		t.Fatalf("got %+v, want large spot 1", tk)
	}
	if _, err := lot.ParkWithCharger("T2", Truck, 0); !errors.Is(err, ErrNoCharger) {
		t.Fatalf("got %v, want ErrNoCharger", err)
	}
}

func TestEVHiddenMotorcycleTakesSmallestChargerSize(t *testing.T) {
	lot := NewLot([]LevelSpec{{Small: 2, Compact: 1, Large: 1, EVCompact: 1, EVLarge: 1}})
	if a, b := mustCharge(t, lot, "M", Motorcycle, 0).Size, mustCharge(t, lot, "M2", Motorcycle, 0).Size; a != Compact || b != Large {
		t.Fatalf("got %v, %v; want compact, large", a, b)
	}
}

func TestEVHiddenFreedChargerSpotCanBeUsedAgain(t *testing.T) {
	lot := NewLot([]LevelSpec{{Compact: 1, EVCompact: 1}})
	lot.Leave(mustCharge(t, lot, "EV", Car, 0).ID, 30)
	if got := mustCharge(t, lot, "EV2", Car, 31).Spot; got != 0 {
		t.Fatalf("got spot %d, want 0", got)
	}
}

func TestEVHiddenNoChargersWithoutCounts(t *testing.T) {
	lot := NewLot([]LevelSpec{{Small: 1, Compact: 1, Large: 1}})
	if _, err := lot.ParkWithCharger("EV", Car, 0); !errors.Is(err, ErrNoCharger) {
		t.Fatalf("got %v, want ErrNoCharger", err)
	}
}

func TestEVHiddenChargingStaysArePriced(t *testing.T) {
	lot := NewLot([]LevelSpec{{Compact: 1, EVCompact: 1}})
	lot.SetHourlyRate(Car, 150)
	if r, _ := lot.Leave(mustCharge(t, lot, "EV", Car, 0).ID, 100); r.Fee != 300 {
		t.Fatalf("got %d, want 300", r.Fee)
	}
}

func TestEVHiddenAvailableCountsChargerSpots(t *testing.T) {
	lot := NewLot([]LevelSpec{{Compact: 3, EVCompact: 1}})
	mustCharge(t, lot, "EV", Car, 0)
	if got := lot.Available(Compact); got != 2 {
		t.Fatalf("got %d, want 2", got)
	}
}
