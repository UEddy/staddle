// Makes this server's own test keys, once. They are written here and never leave: only
// the addresses are published.
//   node server/keys.mjs <private folder> <public file>
import fs from 'node:fs'
import path from 'node:path'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'

const [, , dir, shown] = process.argv
const file = (n) => path.join(dir, n)
if (!fs.existsSync(file('desk.env'))) {
  const [operator, signer, relay] = [generatePrivateKey(), generatePrivateKey(), generatePrivateKey()]
  const at = (k) => privateKeyToAccount(k).address
  const put = (n, words) => fs.writeFileSync(file(n), words, { mode: 0o600 })
  put('web.env', `SIGNER_KEY=${signer}\nRELAY_KEY=${relay}\n`)
  fs.writeFileSync(shown, JSON.stringify({ operator: at(operator), signer: at(signer), relay: at(relay) }))
  put('desk.env', `OPERATOR_KEY=${operator}\nSIGNER_KEY=${signer}\n`)
}
