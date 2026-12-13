import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mask } from './mask.js'

test('mask then restore gives back the exact words; the same number keeps its placeholder', () => {
  const said = 'aadhaar 1234 5678 9012, phone +91 98765 43210, PAN ABCDE1234F, phir se 1234 5678 9012, ghar ka 9123456780'
  const { masked, restore } = mask(said)
  assert.equal(masked, 'aadhaar [ID-1], phone [PHONE-1], PAN [PAN-1], phir se [ID-1], ghar ka [PHONE-2]')
  assert.equal(restore(masked), said)
  assert.equal(restore('[ID-9] is unknown'), '[ID-9] is unknown')
})

test('Aadhaar, mobile and PAN shapes are masked', () => {
  for (const [text, out] of [
    ['123456789012', '[ID-1]'],
    ['1234-5678-9012', '[ID-1]'],
    ['9876543210', '[PHONE-1]'],
    ['98765 43210', '[PHONE-1]'],
    ['+919876543210', '[PHONE-1]'],
    ['+91-98765 43210', '[PHONE-1]'],
    ['09876543210', '[PHONE-1]'],
    ['pan abcde1234f hai', 'pan [PAN-1] hai'],
  ]) assert.equal(mask(text).masked, out, text)
})

test('amounts, years, ranges and short numbers stay as they are', () => {
  for (const text of ['20 kilo', '₹9,000', '₹1,50,000', 'saal 2024', '1998 mein', '1234', '12345', 'pincode 110001', '8-10 hazaar', '60000-70000', '5876543210', 'umar 34'])
    assert.equal(mask(text).masked, text)
})

test('objects: every string and number inside is masked with one table, other values untouched', () => {
  const { masked, restore } = mask({ transcript: 'mera number 9876543210', answers: { phone: { value: 9876543210, confidence: 0.9, ok: true } } })
  assert.deepEqual(masked, { transcript: 'mera number [PHONE-1]', answers: { phone: { value: '[PHONE-1]', confidence: 0.9, ok: true } } })
  assert.deepEqual(restore({ value: '[PHONE-1]', list: ['[PHONE-1]'] }), { value: '9876543210', list: ['9876543210'] })
})
