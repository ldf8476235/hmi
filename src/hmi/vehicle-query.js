export function readVehicleId(params){
  // Prefer the canonical key when both are present; preserve the ID's case.
  return (params.get('vehicleId')??params.get('vehicleid'))?.trim();
}
