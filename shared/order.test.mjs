import test from 'node:test'
import assert from 'node:assert/strict'
import { decode, encode, encodeRelease, receipt } from './order.mjs'

const owner = '0xbe4d2d318cd74961d75135e81d61fc7cbcfb85a6'
const secret = '0x00112233445566778899aabbccddeeff'
const signature = `0x${'ab'.repeat(65)}`
const long = 'utest1' + 'q'.repeat(208)

test('a hold survives the trip, with the longest usual address', () => {
  const o = { owner, zec: 6_250_000n, deadline: 1_798_700_000n, secret, signature, returnTo: long }
  const memo = encode(o)
  assert.ok(memo.length <= 512)
  assert.deepEqual(decode(memo + '\0\0\0'), o)
})

test('switching off survives the trip too', () => {
  const o = { owner, deadline: 1_798_700_000n, secret, signature }
  assert.deepEqual(decode(encodeRelease(o) + '\0'), { release: true, ...o })
  assert.equal(decode(encodeRelease(o) + '.' + long), null)
})

test('anything else is not an order', () => {
  for (const m of ['', 'hello', 'st1.', 'st1.!!!', 'st2.AAAA', 'st1.AAAA.utest1abc', encode({ owner, zec: 1n, deadline: 1n, secret, signature, returnTo: long }) + '.x'])
    assert.equal(decode(m), null)
  assert.equal(decode(encode({ owner, zec: 1n, deadline: 1n, secret, signature, returnTo: 't1notshielded' })), null)
})

test('too long a return address is refused before any money moves', () => {
  assert.throws(() => encode({ owner, zec: 1n, deadline: 1n, secret, signature, returnTo: 'u1' + 'q'.repeat(400) }))
})

test('a receipt needs the secret', () => {
  const txid = '18'.repeat(32)
  assert.notEqual(receipt(txid, secret), receipt(txid, '0x00112233445566778899aabbccddeefe'))
})
