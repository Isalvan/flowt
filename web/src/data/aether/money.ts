/** Euros on screen, integer cents on the wire. Never operate on floats beyond these two conversions. */
export const toMinor = (euros: number): number => {
  if (!Number.isFinite(euros)) throw new Error('Importe no válido');
  // Strings like 12.345 come from inputs already parsed to number: round half away from zero.
  return Math.sign(euros) * Math.round(Math.abs(euros) * 100 + Number.EPSILON);
};

export const fromMinor = (minor: number | null | undefined): number => (minor ?? 0) / 100;

export const fromMinorOrNull = (minor: number | null | undefined): number | null => (minor === null || minor === undefined ? null : minor / 100);
