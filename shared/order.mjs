// What travels inside the shielded memo. The chain sees none of it: which BNB address
// is being paid, how much ZEC stays behind, and where the ZEC should come back to.
//
//   st1.<1, owner, zec, deadline, secret, signature>.<return address>   hold this much steady
//   st1.<2, owner, deadline, secret, signature>                         switch it off
import { concatHex, hexToBytes, bytesToHex, keccak256 } from 'viem'

export const MEMO_LIMIT = 512

const b64 = {
  to: (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  from: (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
}
const uint = (n, size) => hexToBytes(`0x${BigInt(n).toString(16).padStart(size * 2, '0')}`)
const read = (b) => BigInt(bytesToHex(b))

/** zec is in zatoshi: 100,000,000 to one ZEC. */
export function encode({ owner, zec, deadline, secret, signature, returnTo }) {
  const head = concatHex(['0x01', owner, bytesToHex(uint(zec, 8)), bytesToHex(uint(deadline, 5)), secret, signature])
  const memo = `st1.${b64.to(hexToBytes(head))}.${returnTo}`
  if (new TextEncoder().encode(memo).length > MEMO_LIMIT) throw new Error('This return address is too long for one memo.')
  return memo
}

export const encodeRelease = ({ owner, deadline, secret, signature }) =>
  `st1.${b64.to(hexToBytes(concatHex(['0x02', owner, bytesToHex(uint(deadline, 5)), secret, signature])))}`

/** Returns null for anything that isn't an order, so stray payments are simply skipped. */
export function decode(memo) {
  const [tag, body, returnTo, extra] = memo.replace(/\0+$/, '').split('.')
  if (tag !== 'st1' || !body || extra !== undefined) return null
  let b
  try {
    b = b64.from(body)
  } catch {
    return null
  }
  if (b[0] === 2 && b.length === 107 && returnTo === undefined)
    return {
      release: true,
      owner: bytesToHex(b.slice(1, 21)),
      deadline: read(b.slice(21, 26)),
      secret: bytesToHex(b.slice(26, 42)),
      signature: bytesToHex(b.slice(42))
    }
  if (b[0] === 1 && b.length === 115 && /^u(test)?1[a-z0-9]{40,400}$/.test(returnTo ?? ''))
    return {
      owner: bytesToHex(b.slice(1, 21)),
      zec: read(b.slice(21, 29)),
      deadline: read(b.slice(29, 34)),
      secret: bytesToHex(b.slice(34, 50)),
      signature: bytesToHex(b.slice(50)),
      returnTo
    }
  return null
}

/** Proves to whoever knows the secret that a Zcash payment is the one behind an entry
 *  on BNB Chain, and tells nobody else. */
export const receipt = (txid, secret) => keccak256(concatHex([`0x${txid}`, secret]))
export const releaseId = (hash, logIndex) => keccak256(concatHex([hash, `0x${logIndex.toString(16).padStart(64, '0')}`]))

export const domain = (staddle, chainId) => ({ name: 'Staddle', version: '1', chainId, verifyingContract: staddle })
export const types = {
  Hold: [
    { name: 'owner', type: 'address' },
    { name: 'zec', type: 'uint256' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint256' }
  ],
  Release: [
    { name: 'owner', type: 'address' },
    { name: 'to', type: 'address' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint256' }
  ]
}
export const ZAT = 10n ** 8n
export const toWad = (zat) => BigInt(zat) * 10n ** 10n
