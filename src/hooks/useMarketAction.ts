import { useCallback, useState } from 'react'
import { erc20Abi, type Address, type Hash } from 'viem'
import { useAccount, usePublicClient, useSwitchChain, useWriteContract } from 'wagmi'
import { CHAIN_ID, MARKET_ADDRESS, marketAbi, type MarketAction, type Token } from '@/lib/meridian'
import { parseOnchainError } from '@/lib/format'

export type Phase =
  | 'idle'
  | 'switching'
  | 'approving'
  | 'confirming-approval'
  | 'submitting'
  | 'confirming'
  | 'success'
  | 'error'

export interface RunParams {
  token: Token
  action: MarketAction
  amount: bigint
  /** Pass type(uint256).max style sentinel for "repay everything". */
  contractAmount?: bigint
  /** Allowance the market needs. Zero when the action pulls no tokens. */
  approveAmount: bigint
  allowance: bigint
}

export function useMarketAction(onDone: () => void) {
  const { chainId } = useAccount()
  const { switchChainAsync } = useSwitchChain()
  const { writeContractAsync } = useWriteContract()
  const publicClient = usePublicClient({ chainId: CHAIN_ID })

  const [phase, setPhase] = useState<Phase>('idle')
  const [txHash, setTxHash] = useState<Hash | undefined>()
  const [error, setError] = useState<string | undefined>()

  const reset = useCallback(() => {
    setPhase('idle')
    setTxHash(undefined)
    setError(undefined)
  }, [])

  const run = useCallback(
    async (p: RunParams): Promise<boolean> => {
      if (!MARKET_ADDRESS || !publicClient) return false
      const market: Address = MARKET_ADDRESS
      setError(undefined)
      setTxHash(undefined)
      try {
        if (chainId !== CHAIN_ID) {
          setPhase('switching')
          await switchChainAsync({ chainId: CHAIN_ID })
        }

        if (p.approveAmount > 0n && p.allowance < p.approveAmount) {
          setPhase('approving')
          const approvalHash = await writeContractAsync({
            address: p.token.address,
            abi: erc20Abi,
            functionName: 'approve',
            args: [market, p.approveAmount],
            chainId: CHAIN_ID,
          })
          setPhase('confirming-approval')
          const approval = await publicClient.waitForTransactionReceipt({ hash: approvalHash })
          if (approval.status !== 'success') throw new Error('Approval reverted')
        }

        setPhase('submitting')
        const hash = await writeContractAsync({
          address: market,
          abi: marketAbi,
          functionName: p.action,
          args: [p.token.address, p.contractAmount ?? p.amount],
          chainId: CHAIN_ID,
        })
        setTxHash(hash)
        setPhase('confirming')
        const receipt = await publicClient.waitForTransactionReceipt({ hash })
        if (receipt.status !== 'success') throw new Error('Transaction reverted')
        setPhase('success')
        onDone()
        return true
      } catch (e) {
        const message = parseOnchainError(e)
        if (message === 'Transaction cancelled.') {
          setPhase('idle')
          return false
        }
        setError(message)
        setPhase('error')
        return false
      }
    },
    [chainId, onDone, publicClient, switchChainAsync, writeContractAsync],
  )

  return { phase, txHash, error, run, reset }
}
