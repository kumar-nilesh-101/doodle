package parking

import "errors"

type lot struct {
	// TODO
}

func NewLot(levels []LevelSpec) ParkingLot {
	return &lot{}
}

func (l *lot) Park(plate string, t VehicleType, at int64) (Ticket, error) {
	return Ticket{}, errors.New("TODO")
}

func (l *lot) Leave(ticketID string, at int64) (Receipt, error) {
	return Receipt{}, errors.New("TODO")
}

func (l *lot) Available(size SpotSize) int {
	return 0
}
