import { createPublicClient, http, parseAbi, type Address } from 'viem'
import { bscTestnet } from 'viem/chains'
import where from '../../contracts/deployments/97.json'
import network from '../../shared/network.json'

export { network }
export const at = where as { chainId: number; fromBlock: number; staddle: Address; desk: Address; dollar: Address; feed: Address }
export const client = createPublicClient({ chain: bscTestnet, transport: http(network.bscRpc, { batch: true, retryCount: 3 }) })

export const staddleAbi = parseAbi([
  'function keeps(address) view returns (uint256 zec, uint256 bet, uint256 dollars, uint256 entry, uint256 rateMark)',
  'function worth(address owner, uint256 price) view returns (uint256 dollars, uint256 bet, uint256 zec)',
  'function nonces(address) view returns (uint256)',
  'function room() view returns (uint256)',
  'function rate() view returns (uint256)',
  'function poolCash() view returns (uint256)',
  'function totalEntry() view returns (uint256)',
  'function poolValue(uint256 price) view returns (uint256)',
  'function totalSupply() view returns (uint256)',
  'function balanceOf(address) view returns (uint256)',
  'function supply(uint256 dollars, bytes priceUpdate) returns (uint256)',
  'function withdraw(uint256 shares, bytes priceUpdate) returns (uint256)',
  'event Released(address indexed owner, address indexed to, uint256 dollars, uint256 price)',
  'error PoolInUse()',
  'error StalePrice()'
])
export const deskAbi = parseAbi([
  'function used(bytes32) view returns (bool)',
  'function returned(bytes32) view returns (bytes32)'
])
export const dollarAbi = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function lastTap(address) view returns (uint256)',
  'function allowance(address, address) view returns (uint256)',
  'function approve(address, uint256) returns (bool)',
  'function tap()'
])
export const feedAbi = parseAbi(['function latest() view returns (uint256 price, uint256 at)'])

/** The price the contracts are using, and when it was true. The desk posts one every
 *  75 seconds, so an old price means the desk is asleep. */
export async function getPrice() {
  const [price, at_] = await client.readContract({ address: at.feed, abi: feedAbi, functionName: 'latest' })
  return { price, at: Number(at_) }
}

/** The entry that closed this owner's bet, looked for from the moment they asked. */
export async function released(owner: Address, from: bigint) {
  const last = await client.getBlockNumber()
  for (let a = from; a <= last; a += 9000n) {
    const found = await client.getContractEvents({ address: at.staddle, abi: staddleAbi, eventName: 'Released', args: { owner, to: at.desk }, fromBlock: a, toBlock: a + 8999n < last ? a + 8999n : last })
    if (found[0]) return found[0]
  }
  return null
}

export const wad = (n: bigint) => Number(n) / 1e18
export const usd = (n: number, cents = true) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 })
export const zec = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 4 })
export const bnbTx = (h: string) => `${network.bscExplorer}/tx/${h}`
export const zecTx = (h: string) => `${network.zcashExplorer}/tx/${h}`
export const short = (h: string) => `${h.slice(0, 8)}…${h.slice(-6)}`
