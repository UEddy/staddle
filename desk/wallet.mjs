// The desk's shielded wallet: zcash-devtool does the syncing, proving and sending, and
// its database is read here (never written) for the payments and their memos.
import { DatabaseSync } from 'node:sqlite'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'

const run = promisify(execFile)

export class ZcashWallet {
  constructor({ bin, dir, identity, server }) {
    Object.assign(this, { bin, dir, identity, server })
  }

  async cmd(...args) {
    const { stdout, stderr } = await run(this.bin, ['wallet', '-w', this.dir, ...args], { maxBuffer: 64e6, timeout: 600_000 })
    return stdout + stderr
  }

  sync = () => this.cmd('sync', '-s', this.server)
  /** Memos arrive with the full transaction, which light sync leaves out. */
  enhance = () => this.cmd('enhance', '-s', this.server)

  query(sql, ...args) {
    const db = new DatabaseSync(path.join(this.dir, 'data.sqlite'), { readOnly: true })
    try {
      return db.prepare(sql).all(...args)
    } finally {
      db.close()
    }
  }

  tip = () => this.query('select max(height) h from blocks')[0].h

  received() {
    return this.query(
      `select t.txid, t.mined_height height, o.value, o.memo from v_received_outputs o
       join transactions t on t.id_tx = o.transaction_id
       where not o.is_change and o.sent_note_id is null and t.mined_height is not null and o.pool in (2, 3, 4)
       order by t.mined_height, t.tx_index`
    ).map((r) => ({ txid: hex(r.txid), height: r.height, zat: BigInt(r.value), memo: text(r.memo) }))
  }

  /** Payments this wallet made, by memo, whether or not they are mined yet. */
  sent() {
    return this.query(
      `select t.txid, t.mined_height height, t.expiry_height expiry, s.value, s.memo, s.to_address address from sent_notes s
       join transactions t on t.id_tx = s.transaction_id where s.to_account_id is null`
    ).map((r) => ({ txid: hex(r.txid), height: r.height, expiry: r.expiry, zat: BigInt(r.value), memo: text(r.memo), address: r.address }))
  }

  async send(address, zat, memo) {
    const before = new Set(this.sent().map((s) => s.txid))
    await this.cmd('send', '-i', this.identity, '-s', this.server, '--address', address, '--value', String(zat), '--memo', memo)
    // The tool prints other transactions' ids as well, so ask the wallet itself.
    const made = this.sent().find((s) => !before.has(s.txid) && s.memo === memo && s.zat === BigInt(zat))
    if (!made) throw new Error('The payment is not in the wallet after sending.')
    return made.txid
  }
}

const hex = (b) => Buffer.from(b).reverse().toString('hex')
const text = (b) => {
  if (!b || b[0] >= 0xf5) return ''
  return Buffer.from(b).toString('utf8').replace(/\0+$/, '')
}
