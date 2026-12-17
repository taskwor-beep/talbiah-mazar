// Unified SAR <-> DZD currency conversion helper

export function parseSarToDzd(val, fallback = 65) {
  if (!val || typeof val !== 'object') return fallback;

  const sarToDzd = Number(val.sar_to_dzd);
  if (!isNaN(sarToDzd) && sarToDzd > 1) {
    return sarToDzd;
  }

  const dzdToSar = Number(val.dzd_to_sar);
  if (!isNaN(dzdToSar) && dzdToSar > 0) {
    // Live DB stores integer e.g. 65 under dzd_to_sar; schema default stored 0.028
    return dzdToSar >= 1 ? dzdToSar : Number((1 / dzdToSar).toFixed(2));
  }

  return fallback;
}

export function dzdToSar(dzdAmount, sarToDzdRate = 65) {
  const amt = Number(dzdAmount) || 0;
  const rate = Number(sarToDzdRate) > 0 ? Number(sarToDzdRate) : 65;
  return (amt / rate).toFixed(2);
}
