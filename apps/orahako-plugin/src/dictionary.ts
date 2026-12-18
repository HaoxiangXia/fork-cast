import { defineDictionary } from "@orahako/sdk"
import { forkCastMessages } from "@fork-cast/shared"

export const forkCastDictionary = defineDictionary({
  zh: forkCastMessages.zh,
  en: forkCastMessages.en,
})

export type ForkCastDictionary = typeof forkCastDictionary
