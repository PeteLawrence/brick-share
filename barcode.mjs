// Keep leading zeroes. UPC-A and zero-prefixed EAN-13 identify the same item.
export function digits(value) {
  return String(value ?? "").replace(/[\s-]/g, "");
}
export function validBarcode(value) {
  const n = digits(value);
  if (!/^(?:\d{8}|\d{12,14})$/.test(n) || /^0+$/.test(n)) return false;
  return (
    [...n]
      .reverse()
      .reduce((total, c, i) => total + Number(c) * (i % 2 ? 3 : 1), 0) %
      10 ===
    0
  );
}
export function aliases(n) {
  const full = n.padStart(14, "0");
  return [8, 12, 13, 14]
    .map((k) => full.slice(-k))
    .filter((v) => v.padStart(14, "0") === full);
}
