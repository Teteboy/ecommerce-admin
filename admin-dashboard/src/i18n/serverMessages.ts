/**
 * The API answers in English. On a non-English dashboard, the messages a user can meet in normal
 * use are recognised here and shown from the dashboard's own translations; anything else falls
 * back to a translation of the error code (see index.ts), so the user never sees a raw English
 * sentence where a translation exists.
 *
 * Patterns follow the backend's wording. If that wording changes, the message simply stops matching
 * and the error code's translation is shown instead, so nothing breaks.
 */
export type Params = Record<string, string>
export const SERVER_MESSAGES: [RegExp, string, ((m: RegExpMatchArray) => Params)?][] = [
  [/^Invalid e-mail or password\.?$/, 'errors.message.invalidCredentials'],
  [/^Current password is incorrect\.?$/, 'errors.message.currentPasswordIncorrect'],
  [/^The new password must be different from the current one\.?$/, 'errors.message.passwordSame'],
  [/^Password must be at least (\d+) characters\.$/, 'errors.message.passwordShort', (m) => ({ n: m[1] })],
  [/^Password must be at most (\d+) bytes\.$/, 'errors.message.passwordLong', (m) => ({ n: m[1] })],
  [/^Password is too common\.$/, 'errors.message.passwordCommon'],
  [/^Password must not be a single repeated character\.$/, 'errors.message.passwordRepeated'],
  [/^Password must not contain the e-mail address\.$/, 'errors.message.passwordEmail'],
  [/^SKU already exists\.?$/, 'errors.message.skuExists'],
  [/^Email (already exists|is already in use)\.?$/, 'errors.message.emailExists'],
  [/^At least one active super administrator must remain\.?$/, 'errors.message.lastSuperAdmin'],
  [/^Cannot perform operation on your own account\.?$/, 'errors.message.ownAccount'],
  [/^A category cannot be (its own parent|placed inside one of its own sub-categories)\.$/, 'errors.message.categoryCycle'],
  [/^A category named "(.+)" already exists at this level\.$/, 'errors.message.categoryExists', (m) => ({ name: m[1] })],
  [/^Categories can be nested at most (\d+) levels deep\.$/, 'errors.message.categoryDepth', (m) => ({ n: m[1] })],
  [/^An order cannot move from "(\w+)" to "(\w+)"\.$/, 'errors.message.orderTransition', (m) => ({ from: m[1], to: m[2] })],
  [/^Order is now "(\w+)", not "(\w+)"\.$/, 'errors.message.orderChanged', (m) => ({ status: m[1] })],
  [/^Not enough stock for (.+): (-?\d+) available, (\d+) requested\.$/, 'errors.message.notEnoughStock', (m) => ({ sku: m[1], available: m[2], requested: m[3] })],
  [/^Stock is now (-?\d+), not (-?\d+)\./, 'errors.message.stockChanged', (m) => ({ now: m[1] })],
  [/^Quantity must be a whole number\.$/, 'errors.message.wholeQuantity'],
  [/^Only administrators can change the payment status\.$/, 'errors.message.paymentAdminOnly'],
  [/^Only JPEG, PNG, GIF and WebP images are allowed\.$/, 'errors.message.imageType'],
  [/^File is too large\.$/, 'errors.message.fileTooLarge'],
  [/^The image is used by a product\./, 'errors.message.imageInUse'],
  [/^At most (\d+) active keys\./, 'errors.message.tooManyKeys', (m) => ({ n: m[1] })],
]

/** Translation key and parameters for a known server message, or null. */
export function matchServerMessage(message: string): { key: string; params: Params } | null {
  for (const [re, key, params] of SERVER_MESSAGES) {
    const m = message.match(re)
    if (m) return { key, params: params ? params(m) : {} }
  }
  return null
}
