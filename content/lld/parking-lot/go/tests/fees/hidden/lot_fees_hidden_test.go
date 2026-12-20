package parking

import (
	"fmt"
	"testing"
)

func TestFeesHiddenRateAtLeavingTimeApplies(t *testing.T) {
	lot := feesLot()
	lot.SetHourlyRate(Car, 100)
	tk := mustPark(t, lot, "A", Car, 0)
	lot.SetHourlyRate(Car, 300)
	if r, _ := lot.Leave(tk.ID, 30); r.Fee != 300 {
		t.Fatalf("got %d, want 300", r.Fee)
	}
}

func TestFeesHiddenHourBoundaries(t *testing.T) {
	lot := feesLot()
	lot.SetHourlyRate(Car, 10)
	var got []int64
	for i, m := range []int64{0, 14, 59, 120, 121, 1440} {
		r, err := lot.Leave(mustPark(t, lot, fmt.Sprint("P", i), Car, 1000).ID, 1000+m)
		if err != nil {
			t.Fatal(err)
		}
		got = append(got, r.Fee)
	}
	if fmt.Sprint(got) != "[0 0 10 20 30 240]" {
		t.Fatalf("got %v, want [0 0 10 20 30 240]", got)
	}
}

func TestFeesHiddenOneTypeLeavesOthersFree(t *testing.T) {
	lot := feesLot()
	lot.SetHourlyRate(Truck, 900)
	if fee := stay(t, lot, "C", Car, 600); fee != 0 {
		t.Fatalf("got %d, want 0", fee)
	}
}

func TestFeesHiddenReceiptReportsMinutesAndTicket(t *testing.T) {
	lot := feesLot()
	lot.SetHourlyRate(Car, 50)
	tk := mustPark(t, lot, "A", Car, 5)
	r, err := lot.Leave(tk.ID, 125)
	if err != nil || r.Minutes != 120 || r.Fee != 100 || r.Ticket.Plate != "A" {
		t.Fatalf("got %+v, %v", r, err)
	}
}
