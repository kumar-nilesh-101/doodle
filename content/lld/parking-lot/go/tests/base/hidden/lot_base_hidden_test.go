package parking

import (
	"errors"
	"fmt"
	"testing"
)

func TestBaseHiddenMotorcycleFallsBackAcrossLevels(t *testing.T) {
	lot := NewLot([]LevelSpec{{Small: 1, Compact: 1, Large: 1}, {Small: 1}})
	var got []string
	for _, p := range []string{"M1", "M2", "M3", "M4"} {
		tk := mustPark(t, lot, p, Motorcycle, 0)
		got = append(got, fmt.Sprintf("%d:%v", tk.Level, tk.Size))
	}
	if fmt.Sprint(got) != "[0:small 1:small 0:compact 0:large]" {
		t.Fatalf("got %v", got)
	}
	if _, err := lot.Park("M5", Motorcycle, 0); !errors.Is(err, ErrLotFull) {
		t.Fatalf("got %v, want ErrLotFull", err)
	}
}

func TestBaseHiddenLowestNumberedFreeSpotIsReused(t *testing.T) {
	lot := NewLot([]LevelSpec{{Compact: 3}})
	a := mustPark(t, lot, "A", Car, 0)
	b := mustPark(t, lot, "B", Car, 0)
	mustPark(t, lot, "C", Car, 0)
	lot.Leave(b.ID, 5)
	lot.Leave(a.ID, 5)
	if d, e := mustPark(t, lot, "D", Car, 6).Spot, mustPark(t, lot, "E", Car, 6).Spot; d != 0 || e != 1 {
		t.Fatalf("got spots %d, %d; want 0, 1", d, e)
	}
}

func TestBaseHiddenTicketsAreUnique(t *testing.T) {
	lot := NewLot([]LevelSpec{{Small: 5, Compact: 5, Large: 5}})
	ids := map[string]bool{}
	for _, p := range []string{"A", "B", "C", "D"} {
		ids[mustPark(t, lot, p, Car, 0).ID] = true
	}
	if len(ids) != 4 {
		t.Fatalf("got %d distinct ids, want 4", len(ids))
	}
}

func TestBaseHiddenUnknownOrUsedTicketIsRefused(t *testing.T) {
	lot := NewLot([]LevelSpec{{Compact: 1}})
	tk := mustPark(t, lot, "A", Car, 0)
	if _, err := lot.Leave("nope", 1); !errors.Is(err, ErrUnknownTicket) {
		t.Fatalf("unknown: got %v", err)
	}
	if _, err := lot.Leave(tk.ID, 1); err != nil {
		t.Fatal(err)
	}
	if _, err := lot.Leave(tk.ID, 2); !errors.Is(err, ErrUnknownTicket) {
		t.Fatalf("used twice: got %v", err)
	}
}

func TestBaseHiddenLeavingBeforeParkingIsRefused(t *testing.T) {
	lot := NewLot([]LevelSpec{{Compact: 1}})
	tk := mustPark(t, lot, "A", Car, 100)
	if _, err := lot.Leave(tk.ID, 99); !errors.Is(err, ErrBadTime) {
		t.Fatalf("got %v, want ErrBadTime", err)
	}
	if lot.Available(Compact) != 0 {
		t.Fatal("the car should still be parked")
	}
	if r, err := lot.Leave(tk.ID, 100); err != nil || r.Minutes != 0 {
		t.Fatalf("got %+v, %v", r, err)
	}
}

func TestBaseHiddenPlateCanParkAgainAfterLeaving(t *testing.T) {
	lot := NewLot([]LevelSpec{{Compact: 1}})
	lot.Leave(mustPark(t, lot, "A", Car, 0).ID, 1)
	mustPark(t, lot, "A", Car, 2)
}

func TestBaseHiddenLotWithNoLevelsIsFull(t *testing.T) {
	if _, err := NewLot(nil).Park("A", Car, 0); !errors.Is(err, ErrLotFull) {
		t.Fatalf("got %v, want ErrLotFull", err)
	}
}
