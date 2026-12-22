// Cosmetics only: the incoming passenger-vehicle category does not identify make/model.
export function perceptionVehicleKind(hash){
  return hash%3===0?'suv':'sedan';
}
