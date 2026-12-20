package parking

import (
	"errors"
	"testing"
)

func baseLot(levels ...LevelSpec) ParkingLot { return NewLot(levels) }

func mustPark(t *testing.T, lot ParkingLot, plate string, v VehicleType, at int64) Ticket {
	t.Helper()
	tk, err := lot.Park(plate, v, at)
	if err != nil {
		t.Fatalf("Park(%q, %v): %v", plate, v, err)
	}
	return tk
}

func TestBaseCarGetsFirstCompactSpotOnLevel0(t *testing.T) {
	lot := baseLot(LevelSpec{Small: 1, Compact: 2, Large: 1})
	tk := mustPark(t, lot, "CAR-1", Car, 0)
	if tk.Level != 0 || tk.Size != Compact || tk.Spot != 0 || tk.Plate != "CAR-1" {
		t.Fatalf("got %+v, want level 0, compact spot 0", tk)
	}
}

func TestBaseEachVehicleTakesSmallestSizeItFits(t *testing.T) {
	lot := baseLot(LevelSpec{Small: 1, Compact: 1, Large: 1})
	got := []SpotSize{mustPark(t, lot, "M", Motorcycle, 0).Size, mustPark(t, lot, "C", Car, 0).Size, mustPark(t, lot, "T", Truck, 0).Size}
	if got[0] != Small || got[1] != Compact || got[2] != Large {
		t.Fatalf("got %v, want [small compact large]", got)
	}
}

func TestBaseSmallerSizeOnHigherLevelBeatsBiggerSizeOnLevel0(t *testing.T) {
	lot := baseLot(LevelSpec{Large: 1}, LevelSpec{Compact: 1})
	tk := mustPark(t, lot, "C", Car, 0)
	if tk.Level != 1 || tk.Size != Compact {
		t.Fatalf("got level %d %v, want level 1 compact", tk.Level, tk.Size)
	}
}

func TestBaseTruckOnlyFitsLargeSpot(t *testing.T) {
	lot := baseLot(LevelSpec{Small: 3, Compact: 3})
	if _, err := lot.Park("T", Truck, 0); !errors.Is(err, ErrLotFull) {
		t.Fatalf("got %v, want ErrLotFull", err)
	}
}

func TestBaseLeavingFreesSpotAndReturnsReceipt(t *testing.T) {
	lot := baseLot(LevelSpec{Compact: 1})
	tk := mustPark(t, lot, "A", Car, 10)
	if _, err := lot.Park("B", Car, 11); !errors.Is(err, ErrLotFull) {
		t.Fatalf("second car: got %v, want ErrLotFull", err)
	}
	r, err := lot.Leave(tk.ID, 70)
	if err != nil {
		t.Fatal(err)
	}
	if r.Ticket.ID != tk.ID || r.Minutes != 60 || r.Fee != 0 {
		t.Fatalf("got %+v, want ticket %s, 60 minutes, fee 0", r, tk.ID)
	}
	if got := mustPark(t, lot, "B", Car, 71).Spot; got != 0 {
		t.Fatalf("got spot %d, want 0", got)
	}
}

func TestBaseParkedPlateCannotParkAgain(t *testing.T) {
	lot := baseLot(LevelSpec{Compact: 2})
	mustPark(t, lot, "A", Car, 0)
	if _, err := lot.Park("A", Car, 1); !errors.Is(err, ErrAlreadyParked) {
		t.Fatalf("got %v, want ErrAlreadyParked", err)
	}
}

func TestBaseAvailableCountsFreeSpotsOnEveryLevel(t *testing.T) {
	lot := baseLot(LevelSpec{Small: 1, Compact: 2}, LevelSpec{Compact: 3, Large: 1})
	if got := lot.Available(Compact); got != 5 {
		t.Fatalf("got %d compact, want 5", got)
	}
	mustPark(t, lot, "A", Car, 0)
	if got := lot.Available(Compact); got != 4 {
		t.Fatalf("got %d compact after parking, want 4", got)
	}
	if got := lot.Available(Large); got != 1 {
		t.Fatalf("got %d large, want 1", got)
	}
}
