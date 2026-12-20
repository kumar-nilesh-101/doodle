package parking

import (
	"errors"
	"testing"
)

func mustCharge(t *testing.T, lot ParkingLot, plate string, v VehicleType, at int64) Ticket {
	t.Helper()
	tk, err := lot.ParkWithCharger(plate, v, at)
	if err != nil {
		t.Fatalf("ParkWithCharger(%q, %v): %v", plate, v, err)
	}
	return tk
}

func TestEVChargerSpotsAreTheLastOfTheirSize(t *testing.T) {
	lot := NewLot([]LevelSpec{{Compact: 3, EVCompact: 1}})
	tk := mustCharge(t, lot, "EV", Car, 0)
	if tk.Size != Compact || tk.Spot != 2 {
		t.Fatalf("got %v spot %d, want compact spot 2", tk.Size, tk.Spot)
	}
}

func TestEVPlainParkingLeavesChargerSpotsForLast(t *testing.T) {
	lot := NewLot([]LevelSpec{{Compact: 2, EVCompact: 1}})
	if a, b := mustPark(t, lot, "A", Car, 0).Spot, mustPark(t, lot, "B", Car, 0).Spot; a != 0 || b != 1 {
		t.Fatalf("got spots %d, %d; want 0, 1", a, b)
	}
}

func TestEVNoFreeChargerSpotFails(t *testing.T) {
	lot := NewLot([]LevelSpec{{Compact: 2, EVCompact: 1}})
	mustCharge(t, lot, "EV1", Car, 0)
	if _, err := lot.ParkWithCharger("EV2", Car, 0); !errors.Is(err, ErrNoCharger) {
		t.Fatalf("got %v, want ErrNoCharger", err)
	}
	if got := mustPark(t, lot, "B", Car, 0).Spot; got != 0 {
		t.Fatalf("got spot %d, want 0", got)
	}
}
