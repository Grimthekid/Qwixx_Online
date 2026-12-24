/* Seasonal looks, picked from the date; the player can override them. */
const THEMES = {
  classic:   { label: 'Classic', icons: [] },
  christmas: { label: 'Christmas', icons: ['❄', '❄', '🎄', '🎁'] },
  newyear:   { label: 'New Year', icons: ['✨', '🎉', '🥂'] },
  valentine: { label: 'Valentine’s Day', icons: ['💗', '🌹'] },
  easter:    { label: 'Easter', icons: ['🥚', '🌷', '🐇'] },
  summer:    { label: 'Summer', icons: ['☀️', '🐚', '🌴'] },
  halloween: { label: 'Halloween', icons: ['🎃', '🦇', '👻'] }
};

function easterSunday(y) {                       // Gregorian computus
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return new Date(y, Math.floor(n / 31) - 1, (n % 31) + 1);
}

function seasonFor(date) {
  const md = (date.getMonth() + 1) * 100 + date.getDate();
  if (md >= 1230 || md <= 102) return 'newyear';
  if (md >= 1201 || md <= 106) return 'christmas';
  if (md >= 207 && md <= 215) return 'valentine';
  if (Math.abs(date - easterSunday(date.getFullYear())) < 8 * 864e5) return 'easter';
  if (md >= 621 && md <= 831) return 'summer';
  if (md >= 1015 && md <= 1102) return 'halloween';
  return 'classic';
}

function applyTheme(choice) {
  const name = THEMES[choice] ? choice : seasonFor(new Date());
  document.body.dataset.theme = name;
  const sky = document.getElementById('sky');
  sky.innerHTML = '';
  const { icons } = THEMES[name];
  for (let k = 0; icons.length && k < 22; k++) {
    const el = document.createElement('span');
    el.textContent = icons[k % icons.length];
    el.style.cssText = `left:${Math.random() * 100}%;animation-duration:${9 + Math.random() * 10}s;animation-delay:-${Math.random() * 18}s;font-size:${0.8 + Math.random()}rem`;
    sky.append(el);
  }
}

(() => {
  const select = document.getElementById('theme');
  select.innerHTML = '<option value="auto">Theme: Auto</option>' +
    Object.entries(THEMES).map(([k, t]) => `<option value="${k}">${t.label}</option>`).join('');
  try { select.value = localStorage.getItem('qwixx-theme') || 'auto'; } catch { /* no storage */ }
  select.onchange = () => {
    try { localStorage.setItem('qwixx-theme', select.value); } catch { /* no storage */ }
    applyTheme(select.value);
  };
  applyTheme(select.value);
})();
