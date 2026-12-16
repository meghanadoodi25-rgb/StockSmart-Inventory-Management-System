// Browser and API use the same rules. No database or browser dependencies.
export const MAX_STOCK = 1_000_000_000
export const MAX_PRICE = 99_999_999.99
export const operationPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
export const skuPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
export const limits = { name: 120, sku: 64, category: 80, supplierName: 120, reason: 500 }
const labels = {
  name: 'Product name', category: 'Category', supplierName: 'Supplier name',
  minimumStockLevel: 'Minimum stock', stockQuantity: 'Opening quantity', reason: 'Reason'
}
const productFields = ['name', 'sku', 'category', 'supplierName', 'price', 'minimumStockLevel', 'stockQuantity']

export function validText(value, max) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max &&
    !/[\u0000-\u001f\u007f]/.test(value) && /[^\s\p{Cf}]/u.test(value)
}

export function validPrice(value) {
  return Number.isFinite(value) && value >= 0 && value <= MAX_PRICE && Number(value.toFixed(2)) === value
}

function validBody(body) {
  return body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).length > 0
}

export function productError(body, editing = false) {
  if (!validBody(body)) return 'Provide a non-empty product object.'
  if (editing && Object.hasOwn(body, 'stockQuantity')) return 'Use Stock in or Stock out to change stock.'
  if (Object.keys(body).some(key => !productFields.includes(key))) return 'Unexpected product field.'
  for (const key of productFields) {
    if (editing && !Object.hasOwn(body, key)) continue
    const value = body[key]
    if (key === 'sku') {
      if (typeof value !== 'string' || !skuPattern.test(value.trim())) {
        return 'SKU must start with a letter or digit and use 1–64 letters, digits, periods, hyphens or underscores.'
      }
    } else if (key === 'price') {
      if (!validPrice(value)) return 'Price must be between ₹0 and ₹99,999,999.99 with up to two decimal places.'
    } else if (key === 'stockQuantity' || key === 'minimumStockLevel') {
      if (!Number.isSafeInteger(value) || value < 0 || value > MAX_STOCK) {
        return labels[key] + ' must be a whole number from 0 to 1,000,000,000.'
      }
    } else if (!validText(value, limits[key])) {
      return labels[key] + ' must contain 1–' + limits[key] + ' characters on one line.'
    }
  }
  return null
}

export function movementError(body) {
  if (!validBody(body) || Object.keys(body).some(k => !['operationId', 'quantity', 'reason'].includes(k))) {
    return 'Send only operationId, quantity and reason.'
  }
  if (!Number.isSafeInteger(body.quantity) || body.quantity < 1 || body.quantity > MAX_STOCK) {
    return 'Quantity must be a whole number from 1 to 1,000,000,000.'
  }
  if (!validText(body.reason, limits.reason)) return 'Reason must contain 1–500 characters on one line.'
  if (typeof body.operationId !== 'string' || !operationPattern.test(body.operationId)) {
    return 'A UUID v4 operationId is required. Reuse it when retrying.'
  }
  return null
}
