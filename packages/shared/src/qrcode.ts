const PAD0 = 0xec
const PAD1 = 0x11

const QRMode = { MODE_8BIT_BYTE: 4 } as const
const QRErrorCorrectLevel = { L: 1, M: 0, Q: 3, H: 2 } as const

const QRMaskPattern = {
  PATTERN000: 0,
  PATTERN001: 1,
  PATTERN010: 2,
  PATTERN011: 3,
  PATTERN100: 4,
  PATTERN101: 5,
  PATTERN110: 6,
  PATTERN111: 7,
} as const

const EXP_TABLE = new Array<number>(256)
const LOG_TABLE = new Array<number>(256)

for (let i = 0; i < 8; i += 1) EXP_TABLE[i] = 1 << i
for (let i = 8; i < 256; i += 1) {
  EXP_TABLE[i] =
    EXP_TABLE[i - 4]! ^ EXP_TABLE[i - 5]! ^ EXP_TABLE[i - 6]! ^ EXP_TABLE[i - 8]!
}
for (let i = 0; i < 255; i += 1) LOG_TABLE[EXP_TABLE[i]!] = i

function glog(n: number): number {
  if (n < 1) throw new Error(`glog(${n})`)
  return LOG_TABLE[n]!
}

function gexp(n: number): number {
  let v = n
  while (v < 0) v += 255
  while (v >= 255) v -= 255
  return EXP_TABLE[v]!
}

class QRPolynomial {
  readonly num: number[]

  constructor(num: number[], shift: number) {
    let offset = 0
    while (offset < num.length && num[offset] === 0) offset += 1
    this.num = new Array<number>(num.length - offset + shift)
    for (let i = 0; i < num.length - offset; i += 1) {
      this.num[i] = num[i + offset]!
    }
  }

  get(index: number): number {
    return this.num[index] ?? 0
  }

  getLength(): number {
    return this.num.length
  }

  multiply(e: QRPolynomial): QRPolynomial {
    const num = new Array<number>(this.getLength() + e.getLength() - 1).fill(0)
    for (let i = 0; i < this.getLength(); i += 1) {
      for (let j = 0; j < e.getLength(); j += 1) {
        num[i + j] = (num[i + j] ?? 0) ^ gexp(glog(this.get(i)) + glog(e.get(j)))
      }
    }
    return new QRPolynomial(num, 0)
  }

  mod(e: QRPolynomial): QRPolynomial {
    if (this.getLength() - e.getLength() < 0) return this
    const ratio = glog(this.get(0)) - glog(e.get(0))
    const num = new Array<number>(this.getLength())
    for (let i = 0; i < this.getLength(); i += 1) num[i] = this.get(i)
    for (let i = 0; i < e.getLength(); i += 1) {
      num[i] = (num[i] ?? 0) ^ gexp(glog(e.get(i)) + ratio)
    }
    return new QRPolynomial(num, 0).mod(e)
  }
}

const RS_BLOCK_TABLE: readonly (readonly number[])[] = [
  [1, 26, 19], [1, 26, 16], [1, 26, 13], [1, 26, 9],
  [1, 44, 34], [1, 44, 28], [1, 44, 22], [1, 44, 16],
  [1, 70, 55], [1, 70, 44], [2, 35, 17], [2, 35, 13],
  [1, 100, 80], [2, 50, 32], [2, 50, 24], [4, 25, 9],
  [1, 134, 108], [2, 67, 43], [2, 33, 15, 2, 34, 16], [2, 33, 11, 2, 34, 12],
  [2, 86, 68], [4, 43, 27], [4, 43, 19], [4, 43, 15],
  [2, 98, 78], [4, 49, 31], [2, 32, 14, 4, 33, 15], [4, 39, 13, 1, 40, 14],
  [2, 121, 97], [2, 60, 38, 2, 61, 39], [4, 40, 18, 2, 41, 19], [4, 40, 14, 2, 41, 15],
  [2, 146, 116], [3, 58, 36, 2, 59, 37], [4, 36, 16, 4, 37, 17], [4, 36, 12, 4, 37, 13],
  [2, 86, 68, 2, 87, 69], [4, 69, 43, 1, 70, 44], [6, 43, 19, 2, 44, 20], [6, 43, 15, 2, 44, 16],
]

interface RSBlock {
  readonly totalCount: number
  readonly dataCount: number
}

function getRSBlocks(typeNumber: number, errorCorrectLevel: number): RSBlock[] {
  const tableIndex = (typeNumber - 1) * 4 + (errorCorrectLevel === 1 ? 0 : 1)
  const rsBlock =
    typeNumber >= 1 && typeNumber <= 10 ? RS_BLOCK_TABLE[tableIndex] : undefined
  if (!rsBlock) {
    throw new Error("QR_CAPACITY_EXCEEDED")
  }
  const length = rsBlock.length / 3
  const list: RSBlock[] = []
  for (let i = 0; i < length; i += 1) {
    const count = rsBlock[i * 3]!
    const totalCount = rsBlock[i * 3 + 1]!
    const dataCount = rsBlock[i * 3 + 2]!
    for (let j = 0; j < count; j += 1) list.push({ totalCount, dataCount })
  }
  return list
}

class QRBitBuffer {
  readonly buffer: number[] = []
  length = 0

  put(num: number, length: number): void {
    for (let i = 0; i < length; i += 1) {
      this.putBit(((num >>> (length - i - 1)) & 1) === 1)
    }
  }

  putBit(bit: boolean): void {
    const bufIndex = Math.floor(this.length / 8)
    if (this.buffer.length <= bufIndex) this.buffer.push(0)
    if (bit) this.buffer[bufIndex] = (this.buffer[bufIndex] ?? 0) | (0x80 >>> (this.length % 8))
    this.length += 1
  }
}

const PATTERN_POSITION_TABLE: readonly (readonly number[])[] = [
  [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
  [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54],
]

const G15 = (1 << 10) | (1 << 8) | (1 << 5) | (1 << 4) | (1 << 2) | (1 << 1) | (1 << 0)
const G15_MASK = (1 << 14) | (1 << 12) | (1 << 10) | (1 << 4) | (1 << 1)

function getBCHDigit(data: number): number {
  let d = data
  let digit = 0
  while (d !== 0) {
    digit += 1
    d >>>= 1
  }
  return digit
}

function getBCHTypeInfo(data: number): number {
  let d = data << 10
  while (getBCHDigit(d) - getBCHDigit(G15) >= 0) {
    d ^= G15 << (getBCHDigit(d) - getBCHDigit(G15))
  }
  return ((data << 10) | d) ^ G15_MASK
}

function getMask(maskPattern: number, i: number, j: number): boolean {
  switch (maskPattern) {
    case QRMaskPattern.PATTERN000: return (i + j) % 2 === 0
    case QRMaskPattern.PATTERN001: return i % 2 === 0
    case QRMaskPattern.PATTERN010: return j % 3 === 0
    case QRMaskPattern.PATTERN011: return (i + j) % 3 === 0
    case QRMaskPattern.PATTERN100: return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0
    case QRMaskPattern.PATTERN101: return ((i * j) % 2) + ((i * j) % 3) === 0
    case QRMaskPattern.PATTERN110: return (((i * j) % 2) + ((i * j) % 3)) % 2 === 0
    case QRMaskPattern.PATTERN111: return (((i * j) % 3) + ((i + j) % 2)) % 2 === 0
    default: return false
  }
}

function getErrorCorrectPolynomial(errorCorrectLength: number): QRPolynomial {
  let a = new QRPolynomial([1], 0)
  for (let i = 0; i < errorCorrectLength; i += 1) {
    a = a.multiply(new QRPolynomial([1, gexp(i)], 0))
  }
  return a
}

class QRCode {
  typeNumber: number
  readonly errorCorrectLevel: number
  modules: (boolean | null)[][] = []
  moduleCount = 0
  readonly dataList: number[][] = []

  constructor(typeNumber: number, errorCorrectLevel: number) {
    this.typeNumber = typeNumber
    this.errorCorrectLevel = errorCorrectLevel
  }

  addData(data: number[]): void {
    this.dataList.push(data)
  }

  isDark(row: number, col: number): boolean {
    return this.modules[row]?.[col] ?? false
  }

  getModuleCount(): number {
    return this.moduleCount
  }

  make(): void {
    if (this.typeNumber < 1) {
      for (let typeNumber = 1; typeNumber <= 10; typeNumber += 1) {
        const rsBlocks = getRSBlocks(typeNumber, this.errorCorrectLevel)
        const buffer = new QRBitBuffer()
        let totalData = 0
        for (const block of rsBlocks) totalData += block.dataCount
        for (const d of this.dataList) {
          buffer.put(QRMode.MODE_8BIT_BYTE, 4)
          buffer.put(d.length, 8)
          for (const byte of d) buffer.put(byte, 8)
        }
        if (buffer.length <= totalData * 8) {
          this.typeNumber = typeNumber
          break
        }
      }
      if (this.typeNumber < 1) {
        throw new Error("QR_CAPACITY_EXCEEDED")
      }
    }
    this.makeImpl(false, this.getBestMaskPattern())
  }

  private getLostPoint(): number {
    let lostPoint = 0
    for (let row = 0; row < this.moduleCount; row += 1) {
      for (let col = 0; col < this.moduleCount; col += 1) {
        let sameCount = 0
        const dark = this.isDark(row, col)
        for (let r = -1; r <= 1; r += 1) {
          if (row + r < 0 || this.moduleCount <= row + r) continue
          for (let c = -1; c <= 1; c += 1) {
            if (col + c < 0 || this.moduleCount <= col + c) continue
            if (r === 0 && c === 0) continue
            if (dark === this.isDark(row + r, col + c)) sameCount += 1
          }
        }
        if (sameCount > 5) lostPoint += 3 + sameCount - 5
      }
    }
    return lostPoint
  }

  private getBestMaskPattern(): number {
    let minLostPoint = 0
    let pattern = 0
    for (let i = 0; i < 8; i += 1) {
      this.makeImpl(true, i)
      const lostPoint = this.getLostPoint()
      if (i === 0 || minLostPoint > lostPoint) {
        minLostPoint = lostPoint
        pattern = i
      }
    }
    return pattern
  }

  private makeImpl(test: boolean, maskPattern: number): void {
    this.moduleCount = this.typeNumber * 4 + 17
    this.modules = Array.from({ length: this.moduleCount }, () =>
      new Array<boolean | null>(this.moduleCount).fill(null)
    )
    this.setupPositionProbePattern(0, 0)
    this.setupPositionProbePattern(this.moduleCount - 7, 0)
    this.setupPositionProbePattern(0, this.moduleCount - 7)
    this.setupPositionAdjustPattern()
    this.setupTimingPattern()
    this.setupTypeInfo(test, maskPattern)
    this.mapData(this.createData(), maskPattern)
  }

  private setupPositionProbePattern(row: number, col: number): void {
    for (let r = -1; r <= 7; r += 1) {
      if (row + r <= -1 || this.moduleCount <= row + r) continue
      for (let c = -1; c <= 7; c += 1) {
        if (col + c <= -1 || this.moduleCount <= col + c) continue
        this.modules[row + r]![col + c] =
          (0 <= r && r <= 6 && (c === 0 || c === 6)) ||
          (0 <= c && c <= 6 && (r === 0 || r === 6)) ||
          (2 <= r && r <= 4 && 2 <= c && c <= 4)
      }
    }
  }

  private setupTimingPattern(): void {
    for (let r = 8; r < this.moduleCount - 8; r += 1) {
      if (this.modules[r]![6] === null) this.modules[r]![6] = r % 2 === 0
    }
    for (let c = 8; c < this.moduleCount - 8; c += 1) {
      if (this.modules[6]![c] === null) this.modules[6]![c] = c % 2 === 0
    }
  }

  private setupPositionAdjustPattern(): void {
    const pos = PATTERN_POSITION_TABLE[this.typeNumber - 1]
    if (!pos) return
    for (const row of pos) {
      for (const col of pos) {
        if (this.modules[row]![col] !== null) continue
        for (let r = -2; r <= 2; r += 1) {
          for (let c = -2; c <= 2; c += 1) {
            this.modules[row + r]![col + c] =
              r === -2 || r === 2 || c === -2 || c === 2 || (r === 0 && c === 0)
          }
        }
      }
    }
  }

  private setupTypeInfo(test: boolean, maskPattern: number): void {
    const data = (this.errorCorrectLevel << 3) | maskPattern
    const bits = getBCHTypeInfo(data)
    for (let i = 0; i < 15; i += 1) {
      const mod = !test && ((bits >> i) & 1) === 1
      if (i < 6) this.modules[i]![8] = mod
      else if (i < 8) this.modules[i + 1]![8] = mod
      else this.modules[this.moduleCount - 15 + i]![8] = mod

      if (i < 8) this.modules[8]![this.moduleCount - i - 1] = mod
      else if (i < 9) this.modules[8]![15 - i] = mod
      else this.modules[8]![15 - i - 1] = mod
    }
    this.modules[this.moduleCount - 8]![8] = !test
  }

  private mapData(data: number[], maskPattern: number): void {
    let inc = -1
    let row = this.moduleCount - 1
    let bitIndex = 7
    let byteIndex = 0
    for (let col = this.moduleCount - 1; col > 0; col -= 2) {
      if (col === 6) col -= 1
      while (true) {
        for (let c = 0; c < 2; c += 1) {
          if (this.modules[row]![col - c] === null) {
            let dark = false
            if (byteIndex < data.length) {
              dark = (((data[byteIndex] ?? 0) >>> bitIndex) & 1) === 1
            }
            if (getMask(maskPattern, row, col - c)) dark = !dark
            this.modules[row]![col - c] = dark
            bitIndex -= 1
            if (bitIndex === -1) {
              byteIndex += 1
              bitIndex = 7
            }
          }
        }
        row += inc
        if (row < 0 || this.moduleCount <= row) {
          row -= inc
          inc = -inc
          break
        }
      }
    }
  }

  private createData(): number[] {
    const rsBlocks = getRSBlocks(this.typeNumber, this.errorCorrectLevel)
    const buffer = new QRBitBuffer()
    for (const d of this.dataList) {
      buffer.put(QRMode.MODE_8BIT_BYTE, 4)
      buffer.put(d.length, 8)
      for (const byte of d) buffer.put(byte, 8)
    }
    let totalDataCount = 0
    for (const b of rsBlocks) totalDataCount += b.dataCount
    if (buffer.length + 4 <= totalDataCount * 8) buffer.put(0, 4)
    while (buffer.length % 8 !== 0) buffer.putBit(false)
    while (buffer.length < totalDataCount * 8) {
      buffer.put(PAD0, 8)
      if (buffer.length >= totalDataCount * 8) break
      buffer.put(PAD1, 8)
    }

    let offset = 0
    let maxDcCount = 0
    let maxEcCount = 0
    const dcdata: number[][] = new Array(rsBlocks.length)
    const ecdata: number[][] = new Array(rsBlocks.length)

    for (let r = 0; r < rsBlocks.length; r += 1) {
      const dcCount = rsBlocks[r]!.dataCount
      const ecCount = rsBlocks[r]!.totalCount - dcCount
      maxDcCount = Math.max(maxDcCount, dcCount)
      maxEcCount = Math.max(maxEcCount, ecCount)
      dcdata[r] = new Array<number>(dcCount)
      for (let i = 0; i < dcCount; i += 1) {
        dcdata[r]![i] = 0xff & (buffer.buffer[i + offset] ?? 0)
      }
      offset += dcCount
      const rsPoly = getErrorCorrectPolynomial(ecCount)
      const rawPoly = new QRPolynomial(dcdata[r]!, rsPoly.getLength() - 1)
      const modPoly = rawPoly.mod(rsPoly)
      const ecLen = rsPoly.getLength() - 1
      ecdata[r] = new Array<number>(ecLen)
      for (let i = 0; i < ecLen; i += 1) {
        const modIndex = i + modPoly.getLength() - ecLen
        ecdata[r]![i] = modIndex >= 0 ? modPoly.get(modIndex) : 0
      }
    }

    let totalCodeCount = 0
    for (const b of rsBlocks) totalCodeCount += b.totalCount
    const out = new Array<number>(totalCodeCount)
    let index = 0
    for (let i = 0; i < maxDcCount; i += 1) {
      for (let r = 0; r < rsBlocks.length; r += 1) {
        if (i < dcdata[r]!.length) out[index++] = dcdata[r]![i]!
      }
    }
    for (let i = 0; i < maxEcCount; i += 1) {
      for (let r = 0; r < rsBlocks.length; r += 1) {
        if (i < ecdata[r]!.length) out[index++] = ecdata[r]![i]!
      }
    }
    return out
  }
}

function stringToBytes(str: string): number[] {
  const bytes: number[] = []
  for (let i = 0; i < str.length; i += 1) {
    const c = str.charCodeAt(i)
    if (c < 128) bytes.push(c)
    else if (c < 2048) {
      bytes.push(192 | (c >> 6), 128 | (c & 63))
    } else if (c < 65536) {
      bytes.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63))
    } else {
      bytes.push(
        240 | (c >> 18),
        128 | ((c >> 12) & 63),
        128 | ((c >> 6) & 63),
        128 | (c & 63)
      )
    }
  }
  return bytes
}

export function createQRCodeMatrix(text: string): boolean[][] {
  const qr = new QRCode(0, QRErrorCorrectLevel.M)
  qr.addData(stringToBytes(text))
  qr.make()
  const count = qr.getModuleCount()
  return Array.from({ length: count }, (_, r) =>
    Array.from({ length: count }, (_, c) => qr.isDark(r, c))
  )
}

export function getQRCodePathData(text: string, margin = 2): {
  readonly viewBoxSize: number
  readonly path: string
} {
  const matrix = createQRCodeMatrix(text)
  const count = matrix.length
  const viewBoxSize = count + margin * 2
  let path = ""
  for (let r = 0; r < count; r += 1) {
    for (let c = 0; c < count; c += 1) {
      if (matrix[r]?.[c]) {
        path += `M${c + margin},${r + margin}h1v1h-1z `
      }
    }
  }
  return { viewBoxSize, path }
}

export function tryGetQRCodePathData(text: string, margin = 2): {
  readonly viewBoxSize: number
  readonly path: string
} | null {
  if (!text.trim()) return null
  try {
    return getQRCodePathData(text, margin)
  } catch {
    return null
  }
}
