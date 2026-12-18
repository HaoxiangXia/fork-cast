import { createContext, useContext, type ReactNode } from "react"
import type { ForkCastPlatformAdapter } from "./types"

const defaultAdapter: ForkCastPlatformAdapter = {
  notify: () => {},
}

const PlatformContext = createContext<ForkCastPlatformAdapter>(defaultAdapter)

export function ForkCastPlatformProvider({
  adapter,
  children,
}: {
  readonly adapter: ForkCastPlatformAdapter
  readonly children: ReactNode
}): ReactNode {
  return (
    <PlatformContext.Provider value={adapter}>
      {children}
    </PlatformContext.Provider>
  )
}

export function useForkCastPlatform(): ForkCastPlatformAdapter {
  return useContext(PlatformContext)
}
