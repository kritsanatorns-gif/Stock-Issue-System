export function isHousekeepingEligible(division, department, unitRef) {
  return String(division ?? '').trim().toUpperCase() === 'PN'
    && String(department ?? '').trim().toUpperCase() === 'PP'
    && ['IMA', 'IMB'].includes(String(unitRef ?? '').trim().toUpperCase())
}
