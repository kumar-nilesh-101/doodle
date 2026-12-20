package parking

import "testing"

func feesLot() ParkingLot { return NewLot([]LevelSpec{{Small: 2, Compact: 2, Large: 2}}) }

func stay(t *testing.T, lot ParkingLot, plate string, v VehicleType, minutes int64) int64 {
	t.Helper()
	r, err := lot.Leave(mustPark(t, lot, plate, v, 0).ID, minutes)
	if err != nil {
		t.Fatal(err)
	}
	return r.Fee
}

func TestFeesFreeUntilARateIsSet(t *testing.T) {
	if fee := stay(t, feesLot(), "A", Car, 300); fee != 0 {
		t.Fatalf("got %d, want 0", fee)
	}
}

func TestFeesEveryStartedHourIsCharged(t *testing.T) {
	lot := feesLot()
	lot.SetHourlyRate(Car, 200)
	if a, b := stay(t, lot, "A", Car, 60), stay(t, lot, "B", Car, 61); a != 200 || b != 400 {
		t.Fatalf("60 min: %d (want 200), 61 min: %d (want 400)", a, b)
	}
}

func TestFeesStaysUnder15MinutesAreFree(t *testing.T) {
	lot := feesLot()
	lot.SetHourlyRate(Car, 200)
	if a, b := stay(t, lot, "A", Car, 14), stay(t, lot, "B", Car, 15); a != 0 || b != 200 {
		t.Fatalf("14 min: %d (want 0), 15 min: %d (want 200)", a, b)
	}
}

func TestFeesRatesArePerVehicleType(t *testing.T) {
	lot := feesLot()
	lot.SetHourlyRate(Motorcycle, 100)
	lot.SetHourlyRate(Truck, 500)
	if m, tr := stay(t, lot, "M", Motorcycle, 90), stay(t, lot, "T", Truck, 90); m != 200 || tr != 1000 {
		t.Fatalf("motorcycle %d (want 200), truck %d (want 1000)", m, tr)
	}
}
