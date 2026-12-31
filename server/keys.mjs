// Makes this desk's own test keys, once. They never leave the server: only the addresses
// are published, and the contracts are then deployed to name them.
//   node server/keys.mjs <private folder> <public folder>
import fs from 'node:fs'
import path from 'node:path'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'

const [, , home, shown] = process.argv
const operator = generatePrivateKey(), signer = generatePrivateKey()
fs.writeFileSync(path.join(shown, 'desk.json'), JSON.stringify({ operator: privateKeyToAccount(operator).address, signer: privateKeyToAccount(signer).address }))
fs.writeFileSync(path.join(home, 'desk.env.new'), `OPERATOR_KEY=${operator}\nSIGNER_KEY=${signer}\n`, { mode: 0o600 })
fs.renameSync(path.join(home, 'desk.env.new'), path.join(home, 'desk.env'))
