import { NoirZcashWalletAdapter } from '@rhea-finance/zcash-wallet-adapter/noir-wallet'
import { keccak256, stringToBytes, type Hex } from 'viem'
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts'

export const NOIR_STORE = 'https://chromewebstore.google.com/detail/noir-wallet/mfoghjbpfanobmnoemoepenjjcmfpmdn'

const adapter = new NoirZcashWalletAdapter({ network: 'testnet' })

/** The BNB side needs a key, and nobody should have to look after a second wallet. Noir
 *  gives the same signature for the same words every time, so the key is made from it and
 *  never stored: sign again and it is back. */
const WORDS = [
  'Staddle, on test networks',
  '',
  'This signature makes the key to the dollar half of your balance on BNB Chain.',
  'Sign it only on Staddle. Anyone who gets it can switch your balance off.'
].join('\n')

export interface Connected {
  shielded: string
  balance: number
}

export class WrongNetwork extends Error {}
export class NoWallet extends Error {}

export async function connect(): Promise<Connected> {
  if (!(await adapter.detect())) throw new NoWallet('Noir Wallet isn’t in this browser.')
  await adapter.connect()
  const shielded = adapter.shieldedAddress
  if (!shielded) throw new Error('Noir didn’t share a shielded address. Unlock it and connect again.')
  if (!shielded.startsWith('utest1')) throw new WrongNetwork('Noir is on the main network. Turn on Testnet Mode under Settings, Developer Settings, then connect again.')
  return { shielded, balance: await balance() }
}

export async function balance() {
  const b = await adapter.getBalance()
  return Number(b.available ?? b.shielded ?? 0)
}

export async function dollarKey(): Promise<PrivateKeyAccount> {
  const { signature } = await adapter.signMessage(WORDS, { signingMode: 'derived' })
  return privateKeyToAccount(keccak256(stringToBytes(`staddle:${signature}`)) as Hex)
}

export const send = (to: string, amount: string, memo: string) =>
  adapter.sendTransaction({ to, amount, memo, fundingSource: 'shielded' })

export function explain(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  if (/reject|denied|cancel/i.test(m)) return 'You cancelled in Noir. Nothing was sent.'
  if (/insufficient/i.test(m)) return 'There isn’t enough spendable shielded ZEC. New coins need about ten confirmations, a few minutes.'
  return m
}
