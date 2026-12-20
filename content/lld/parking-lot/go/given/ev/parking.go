// Given: the types and the interface. Implement ParkingLot in lot.go.
package parking

import "errors"

type VehicleType int

const (
	Motorcycle VehicleType = iota
	Car
	Truck
)

func (v VehicleType) String() string { return [...]string{"motorcycle", "car", "truck"}[v] }

type SpotSize int

const (
	Small SpotSize = iota
	Compact
	Large
)

func (s SpotSize) String() string { return [...]string{"small", "compact", "large"}[s] }

// LevelSpec says how many spots of each size one level has. Of the compact spots, the last
// EVCompact have chargers; of the large spots, the last EVLarge.
type LevelSpec struct {
	Small, Compact, Large int
	EVCompact, EVLarge    int
}

type Ticket struct {
	ID    string
	Plate string
	Type  VehicleType
	Level int
	Size  SpotSize
	Spot  int   // spot number within its level and size, from 0
	At    int64 // minute the vehicle parked
}

type Receipt struct {
	Ticket  Ticket
	Minutes int64
	Fee     int64 // in cents
}

type ParkingLot interface {
	Park(plate string, t VehicleType, at int64) (Ticket, error)
	Leave(ticketID string, at int64) (Receipt, error)
	Available(size SpotSize) int
	// SetHourlyRate sets the cents per started hour for a vehicle type (0 until set).
	SetHourlyRate(t VehicleType, cents int64)
	// ParkWithCharger parks in a spot with a charger only.
	ParkWithCharger(plate string, t VehicleType, at int64) (Ticket, error)
}

var (
	ErrLotFull       = errors.New("lot full")
	ErrAlreadyParked = errors.New("plate already parked")
	ErrUnknownTicket = errors.New("unknown ticket")
	ErrBadTime       = errors.New("leaving before parking")
	ErrNoCharger     = errors.New("no charger spot")
)
