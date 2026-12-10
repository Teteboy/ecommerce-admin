// ==== BEGIN SHARED DATE BLOCK =====================================================================
// Same code in each script that reads dates.
/** For dates written a/b/yyyy: DMY if a day > 12 appears first, MDY if second, else AMBIGUOUS. */
function detectDateOrder(values, requested) {
  if (requested) {
    const v = String(requested).toUpperCase();
    if (!['DMY', 'MDY', 'YMD'].includes(v)) throw new InputError('BAD_OPTION', '--date-format must be DMY, MDY or YMD.');
    return v;
  }
  let [dmy, mdy, seen] = [false, false, false];
  for (const raw of values) {
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-]\d{4}/.exec(String(raw).trim());
    if (m) (seen = true), (dmy ||= +m[1] > 12), (mdy ||= +m[2] > 12);
  }
  if (dmy && mdy) throw new InputError('MIXED_DATE_FORMATS', 'Dates mix day-first and month-first order (--date-format).');
  return dmy ? 'DMY' : mdy ? 'MDY' : seen ? 'AMBIGUOUS' : 'YMD';
}

/** Returns "YYYY-MM-DD" (time ignored) or null when the value is not a real date. */
function parseDate(raw, order) {
  const s = String(raw ?? '').trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:$|[T\s])/.exec(s);
  let y, mo, d;
  if (m) [, y, mo, d] = m;
  else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:$|[T\s])/.exec(s))) {
    if (order === 'MDY') [, mo, d, y] = m;
    else if (order === 'DMY' || m[1] === m[2]) [, d, mo, y] = m;
    else return null;
  } else return null;
  const dt = new Date(Date.UTC(+y, +mo - 1, +d));
  return dt.getUTCFullYear() === +y && dt.getUTCMonth() === +mo - 1 && dt.getUTCDate() === +d ? dt.toISOString().slice(0, 10) : null;
}

const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
function isoOption(v, name) {
  if (v === undefined) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v)) || !parseDate(v)) throw new InputError('BAD_OPTION', `--${name} must be a date written YYYY-MM-DD.`);
  return String(v);
}
// ==== END SHARED DATE BLOCK =======================================================================
