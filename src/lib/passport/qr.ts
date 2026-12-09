/**
 * QR code minimale (byte mode, versioni 1-3, correzione M, un solo blocco).
 * Il contenuto e' un token opaco di al massimo 26 byte: bastano queste versioni.
 * Nessuna dipendenza esterna. Riferimento: ISO/IEC 18004.
 */

const DATA_CODEWORDS: Record<number, number> = { 1: 16, 2: 28, 3: 44 };
const ECC_CODEWORDS: Record<number, number> = { 1: 10, 2: 16, 3: 26 };
const ALIGNMENT_CENTER: Record<number, number[]> = { 1: [], 2: [18], 3: [22] };

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let value = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = value;
    LOG[value] = i;
    value <<= 1;
    if (value & 0x100) value ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255];
}

function gfMul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
}

function buildData(bytes: number[], version: number): number[] {
  const capacity = DATA_CODEWORDS[version];
  const bits: number[] = [];
  const push = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1);
  };

  push(0b0100, 4); // byte mode
  push(bytes.length, 8); // versioni 1-9: conteggio a 8 bit
  for (const byte of bytes) push(byte, 8);

  const maxBits = capacity * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) byte = (byte << 1) | bits[i + j];
    data.push(byte);
  }
  const pads = [0xec, 0x11];
  let index = 0;
  while (data.length < capacity) {
    data.push(pads[index % 2]);
    index += 1;
  }
  return data;
}

function rsGenerator(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly.slice(1);
}

function rsRemainder(data: number[], degree: number): number[] {
  const generator = rsGenerator(degree);
  const remainder = new Array<number>(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ remainder[0];
    remainder.shift();
    remainder.push(0);
    for (let j = 0; j < degree; j += 1) remainder[j] ^= gfMul(generator[j], factor);
  }
  return remainder;
}

type Matrix = boolean[][];

function buildMatrix(version: number, codewords: number[], mask: number): Matrix {
  const size = 17 + 4 * version;
  const modules: Matrix = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const reserved: Matrix = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));

  const setFunction = (row: number, col: number, dark: boolean) => {
    if (row < 0 || col < 0 || row >= size || col >= size) return;
    modules[row][col] = dark;
    reserved[row][col] = true;
  };

  const drawFinder = (row: number, col: number) => {
    for (let dy = -1; dy <= 7; dy += 1) {
      for (let dx = -1; dx <= 7; dx += 1) {
        const distance = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
        setFunction(row + dy, col + dx, distance !== 2 && distance !== 4);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  for (let i = 8; i < size - 8; i += 1) {
    setFunction(6, i, i % 2 === 0);
    setFunction(i, 6, i % 2 === 0);
  }

  for (const row of ALIGNMENT_CENTER[version]) {
    for (const col of ALIGNMENT_CENTER[version]) {
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          const distance = Math.max(Math.abs(dx), Math.abs(dy));
          setFunction(row + dy, col + dx, distance !== 1);
        }
      }
    }
  }

  // Zone riservate al formato (15 bit x 2 copie) e modulo sempre scuro.
  for (let i = 0; i <= 5; i += 1) setFunction(8, i, false);
  setFunction(8, 7, false);
  setFunction(8, 8, false);
  setFunction(7, 8, false);
  for (let i = 9; i < 15; i += 1) setFunction(8, 14 - i, false);
  for (let i = 0; i < 8; i += 1) setFunction(8, size - 1 - i, false);
  for (let i = 8; i < 15; i += 1) setFunction(size - 15 + i, 8, false);
  // Modulo sempre scuro: va riservato prima di sistemare i dati.
  setFunction(size - 8, 8, true);

  let bitIndex = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vertical = 0; vertical < size; vertical += 1) {
      for (let j = 0; j < 2; j += 1) {
        const col = right - j;
        const upward = ((right + 1) & 2) === 0;
        const row = upward ? size - 1 - vertical : vertical;
        if (!reserved[row][col] && bitIndex < codewords.length * 8) {
          modules[row][col] = ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) !== 0;
          bitIndex += 1;
        }
      }
    }
  }

  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (!reserved[row][col] && maskBit(mask, row, col)) {
        modules[row][col] = !modules[row][col];
      }
    }
  }

  drawFormat(modules, size, mask);
  return modules;
}

function maskBit(mask: number, row: number, col: number): boolean {
  const y = row;
  const x = col;
  switch (mask) {
    case 0:
      return (x + y) % 2 === 0;
    case 1:
      return y % 2 === 0;
    case 2:
      return x % 3 === 0;
    case 3:
      return (x + y) % 3 === 0;
    case 4:
      return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
    case 5:
      return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6:
      return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    default:
      return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
  }
}

function drawFormat(modules: Matrix, size: number, mask: number): void {
  const data = (0b00 << 3) | mask; // correzione M = 00
  let remainder = data;
  for (let i = 0; i < 10; i += 1) {
    remainder = (remainder << 1) ^ (((remainder >>> 9) & 1) * 0x537);
  }
  const bits = ((data << 10) | remainder) ^ 0x5412;
  const bit = (index: number) => ((bits >>> index) & 1) !== 0;

  for (let i = 0; i <= 5; i += 1) modules[8][i] = bit(i);
  modules[8][7] = bit(6);
  modules[8][8] = bit(7);
  modules[7][8] = bit(8);
  for (let i = 9; i < 15; i += 1) modules[8][14 - i] = bit(i);

  for (let i = 0; i < 8; i += 1) modules[8][size - 1 - i] = bit(i);
  for (let i = 8; i < 15; i += 1) modules[size - 15 + i][8] = bit(i);
  modules[size - 8][8] = true;
}

function penalty(matrix: Matrix): number {
  const size = matrix.length;
  let score = 0;

  const runScore = (run: number) => (run >= 5 ? 3 + run - 5 : 0);

  for (let row = 0; row < size; row += 1) {
    let run = 1;
    for (let col = 1; col < size; col += 1) {
      if (matrix[row][col] === matrix[row][col - 1]) run += 1;
      else {
        score += runScore(run);
        run = 1;
      }
    }
    score += runScore(run);
  }
  for (let col = 0; col < size; col += 1) {
    let run = 1;
    for (let row = 1; row < size; row += 1) {
      if (matrix[row][col] === matrix[row - 1][col]) run += 1;
      else {
        score += runScore(run);
        run = 1;
      }
    }
    score += runScore(run);
  }

  for (let row = 0; row < size - 1; row += 1) {
    for (let col = 0; col < size - 1; col += 1) {
      const value = matrix[row][col];
      if (
        matrix[row][col + 1] === value &&
        matrix[row + 1][col] === value &&
        matrix[row + 1][col + 1] === value
      ) {
        score += 3;
      }
    }
  }

  const finderPatterns = ["10111010000", "00001011101"];
  const check = (sequence: string) => {
    for (const pattern of finderPatterns) {
      let index = sequence.indexOf(pattern);
      while (index !== -1) {
        score += 40;
        index = sequence.indexOf(pattern, index + 1);
      }
    }
  };
  for (let row = 0; row < size; row += 1) {
    check(matrix[row].map((value) => (value ? "1" : "0")).join(""));
  }
  for (let col = 0; col < size; col += 1) {
    check(matrix.map((line) => (line[col] ? "1" : "0")).join(""));
  }

  let dark = 0;
  for (const row of matrix) for (const value of row) if (value) dark += 1;
  const total = size * size;
  score += Math.floor(Math.abs((dark * 100) / total - 50) / 5) * 10;
  return score;
}

export function qrMatrix(text: string): Matrix {
  const bytes = Array.from(new TextEncoder().encode(text));
  let version = 1;
  while (version <= 3 && bytes.length > DATA_CODEWORDS[version] - 2) version += 1;
  if (version > 3) throw new Error("Contenuto QR troppo lungo.");
  if (bytes.length === 0) throw new Error("Contenuto QR mancante.");

  const data = buildData(bytes, version);
  const codewords = [...data, ...rsRemainder(data, ECC_CODEWORDS[version])];

  let best: Matrix | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < 8; mask += 1) {
    const matrix = buildMatrix(version, codewords, mask);
    const score = penalty(matrix);
    if (score < bestScore) {
      best = matrix;
      bestScore = score;
    }
  }
  return best as Matrix;
}

/** SVG con margine di silenzio di 4 moduli. */
export function qrSvg(text: string): string {
  const matrix = qrMatrix(text);
  const size = matrix.length;
  const total = size + 8;
  let path = "";
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (matrix[row][col]) path += `M${col + 4} ${row + 4}h1v1h-1z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="100%" height="100%" shape-rendering="crispEdges" role="img" aria-label="QR code del passaporto"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${path}" fill="#111111"/></svg>`;
}
