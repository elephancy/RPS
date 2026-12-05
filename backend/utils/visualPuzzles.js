const crypto = require('node:crypto');

const range = (size) => Array.from({ length: size }, (_, index) => index);
const coordinate = (cell, size) => [Math.floor(cell / size), cell % size];
const cellIndex = ([row, col], size) => row * size + col;
const isCoordinate = (point, size) =>
  Array.isArray(point) && point.length === 2 &&
  [point[0], point[1]].every((part) => Number.isInteger(part) && part >= 0 && part < size);

function choose(items) {
  return items[crypto.randomInt(items.length)];
}

function shuffle(items) {
  const result = [...items];
  for (let end = result.length - 1; end > 0; end--) {
    const index = crypto.randomInt(end + 1);
    [result[index], result[end]] = [result[end], result[index]];
  }
  return result;
}

function neighbors(cell, size) {
  const [r, c] = coordinate(cell, size);
  return [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]
    .filter((point) => isCoordinate(point, size))
    .map((point) => cellIndex(point, size));
}

function toGrid(cells, size) {
  return range(size).map((row) => cells.slice(row * size, (row + 1) * size));
}

function transpose(grid) {
  return grid.map((_, col) => grid.map((row) => row[col]));
}

function conflictList(size) {
  const cells = new Set();
  return {
    add(...points) {
      for (const point of points) {
        if (isCoordinate(point, size)) cells.add(cellIndex(point, size));
      }
    },
    result(complete = true) {
      return { valid: complete && cells.size === 0, conflicts: [...cells].map((cell) => coordinate(cell, size)) };
    },
  };
}

function validateGrid(size, grid, values, conflicts) {
  if (!Array.isArray(grid) || grid.length !== size) return false;
  let valid = true;
  for (let r = 0; r < size; r++) {
    const line = grid[r];
    if (!Array.isArray(line) || line.length !== size) {
      valid = false;
      range(size).forEach((c) => conflicts.add([r, c]));
      continue;
    }
    for (let c = 0; c < size; c++) {
      if (!values.includes(line[c])) {
        valid = false;
        conflicts.add([r, c]);
      }
    }
  }
  return valid;
}

function generateQueens(difficulty) {
  const size = difficulty === 'hard' ? 6 : 5;
  const cells = range(size * size);
  const columns = range(size);

  function placeQueens(used) {
    if (used.length === size) return used;
    for (const col of shuffle(columns)) {
      if (used.includes(col) || Math.abs(col - used.at(-1)) <= 1) continue;
      const result = placeQueens([...used, col]);
      if (result) return result;
    }
    return null;
  }

  const queens = placeQueens([]).map((col, row) => [row, col]);
  const seeds = queens.map((point) => cellIndex(point, size));
  const regions = cells.map((cell) => seeds.indexOf(cell));

  // Give each seed its own adjacent cell before letting regions compete for space.
  function pairSeeds(region) {
    if (region === size) return true;
    for (const cell of shuffle(neighbors(seeds[region], size))) {
      if (regions[cell] !== -1) continue;
      regions[cell] = region;
      if (pairSeeds(region + 1)) return true;
      regions[cell] = -1;
    }
    return false;
  }

  if (!pairSeeds(0)) throw new Error('Cannot grow queen regions');
  for (let remaining = cells.length - 2 * size; remaining > 0; remaining--) {
    const frontier = cells.flatMap((cell) => regions[cell] === -1 ? [] :
      neighbors(cell, size).filter((next) => regions[next] === -1)
        .map((next) => [next, regions[cell]]));
    const [cell, region] = choose(frontier);
    regions[cell] = region;
  }

  const [row, col] = choose(queens);
  return {
    prompt: { size, regions: toGrid(regions, size), lockedQueens: [{ row, col }] },
    solution: { queens },
  };
}

function validateQueens({ size, regions, lockedQueens }, solution) {
  const queens = solution?.queens;
  const conflicts = conflictList(size);
  if (!Array.isArray(queens) || queens.length > size) return conflicts.result(false);
  const positions = queens.filter((point) => isCoordinate(point, size));

  for (const { row, col } of lockedQueens) {
    if (!positions.some(([r, c]) => r === row && c === col)) conflicts.add([row, col]);
  }
  positions.forEach(([r, c], index) => {
    for (const [r2, c2] of positions.slice(index + 1)) {
      if (r === r2 || c === c2 || regions[r][c] === regions[r2][c2] ||
          Math.max(Math.abs(r - r2), Math.abs(c - c2)) <= 1) {
        conflicts.add([r, c], [r2, c2]);
      }
    }
  });
  return conflicts.result(queens.length === size && positions.length === size);
}

function runs(line) {
  const lengths = [];
  let run = 0;
  for (const value of [...line, 0]) {
    if (value) run += 1;
    else if (run) {
      lengths.push(run);
      run = 0;
    }
  }
  return lengths;
}

function generateNonogram(difficulty) {
  const size = difficulty === 'hard' ? 7 : 5;
  const area = size * size;
  const target = crypto.randomInt(Math.ceil(area * 0.45), Math.floor(area * 0.65) + 1);
  const filled = new Set([crypto.randomInt(area)]);
  while (filled.size < target) {
    const frontier = new Set([...filled].flatMap((cell) => neighbors(cell, size)));
    const available = [...frontier].filter((cell) => !filled.has(cell));
    filled.add(choose(available));
  }
  const grid = toGrid(range(area).map((cell) => Number(filled.has(cell))), size);
  return {
    prompt: { size, rowClues: grid.map(runs), colClues: transpose(grid).map(runs) },
    solution: { grid },
  };
}

function validateNonogram({ size, rowClues, colClues }, solution) {
  const grid = solution?.grid;
  const conflicts = conflictList(size);
  if (!validateGrid(size, grid, [0, 1], conflicts)) return conflicts.result(false);

  for (const [lines, clues, isColumn] of [[grid, rowClues, false], [transpose(grid), colClues, true]]) {
    lines.forEach((line, index) => {
      if (runs(line).join(',') !== clues[index].join(',')) {
        line.forEach((_, offset) => conflicts.add(isColumn ? [offset, index] : [index, offset]));
      }
    });
  }
  return conflicts.result();
}

const TANGO_SIZE = 6;

function tangoLineConflicts(line) {
  const repeats = [];
  for (let i = 0; i + 2 < line.length; i++) {
    if (line[i] === line[i + 1] && line[i] === line[i + 2]) repeats.push(i, i + 1, i + 2);
  }
  return [1, 2].some((value) => line.filter((cell) => cell === value).length > TANGO_SIZE / 2)
    ? range(line.length)
    : repeats;
}

const TANGO_ROWS = range(2 ** TANGO_SIZE)
  .map((mask) => range(TANGO_SIZE).map((bit) => 1 + ((mask >> bit) & 1)))
  .filter((line) => tangoLineConflicts(line).length === 0);

function edgeSatisfied(a, b, kind) {
  return (a === b) === (kind === '=');
}

function solveTango({ givens, constraints }, limit, randomize = false) {
  const candidates = range(TANGO_SIZE).map((r) => {
    const rows = randomize ? shuffle(TANGO_ROWS) : TANGO_ROWS;
    const fixed = givens.filter((given) => given.r === r);
    const horizontal = constraints.filter((edge) => edge.r1 === r && edge.r2 === r);
    return rows.filter((row) =>
      fixed.every(({ c, v }) => row[c] === v) &&
      horizontal.every(({ c1, c2, kind }) => edgeSatisfied(row[c1], row[c2], kind)));
  });
  const vertical = range(TANGO_SIZE).map((r) =>
    constraints.filter((edge) => edge.r2 === r && edge.r1 !== r));
  const grid = [];
  const solutions = [];

  function search() {
    const r = grid.length;
    if (r === TANGO_SIZE) {
      solutions.push([...grid]);
      return;
    }
    for (const row of candidates[r]) {
      if (!vertical[r].every(({ r1, c1, c2, kind }) => edgeSatisfied(grid[r1][c1], row[c2], kind))) continue;
      if (row.some((v, c) => tangoLineConflicts([...grid.map((line) => line[c]), v]).length)) continue;
      grid.push(row);
      search();
      grid.pop();
      if (solutions.length === limit) break;
    }
  }

  search();
  return solutions;
}

function generateTango(difficulty) {
  const size = TANGO_SIZE;
  const [grid] = solveTango({ givens: [], constraints: [] }, 1, true);
  const cells = range(size * size);
  const givens = shuffle(cells).map((cell) => {
    const [r, c] = coordinate(cell, size);
    return { r, c, v: grid[r][c] };
  });
  const constraints = shuffle(boardEdges(size)).map(([a, b]) => {
    const [r1, c1] = coordinate(a, size);
    const [r2, c2] = coordinate(b, size);
    return { r1, c1, r2, c2, kind: grid[r1][c1] === grid[r2][c2] ? '=' : 'x' };
  });
  const prompt = {
    size,
    givens: givens.splice(0, difficulty === 'hard' ? 4 : 9),
    constraints: constraints.splice(0, difficulty === 'hard' ? 8 : 12),
  };
  while (solveTango(prompt, 2).length > 1) {
    prompt.givens.push(givens.pop());
  }
  return { prompt, solution: { grid } };
}

function validateTango({ size, givens, constraints }, solution) {
  const grid = solution?.grid;
  const conflicts = conflictList(size);
  if (!validateGrid(size, grid, [1, 2], conflicts)) return conflicts.result(false);

  for (const { r, c, v } of givens) {
    if (grid[r][c] !== v) conflicts.add([r, c]);
  }
  for (const { r1, c1, r2, c2, kind } of constraints) {
    if (!edgeSatisfied(grid[r1][c1], grid[r2][c2], kind)) conflicts.add([r1, c1], [r2, c2]);
  }
  grid.forEach((line, r) => {
    for (const c of tangoLineConflicts(line)) conflicts.add([r, c]);
  });
  transpose(grid).forEach((line, c) => {
    for (const r of tangoLineConflicts(line)) conflicts.add([r, c]);
  });
  return conflicts.result();
}

function boardEdges(size) {
  return range(size * size).flatMap((cell) =>
    neighbors(cell, size).filter((next) => next > cell).map((next) => [cell, next]));
}

function edgeKey(a, b) {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

function generateZip(difficulty) {
  const size = difficulty === 'hard' ? 6 : 5;
  const checkpointCount = size === 6 ? 8 : 6;
  let cells = range(size).flatMap((r) =>
    range(size).map((c) => r * size + (r % 2 ? size - 1 - c : c)));

  // A backbite connects one endpoint to a nonconsecutive neighbor, then
  // reverses the intervening path segment to keep each cell visited once.
  for (let step = 0; step < size * size * 8; step++) {
    if (crypto.randomInt(2)) cells.reverse();
    const choices = neighbors(cells[0], size).filter((cell) => cell !== cells[1]);
    if (choices.length) {
      const pivot = cells.indexOf(choose(choices));
      cells = [...cells.slice(0, pivot).reverse(), ...cells.slice(pivot)];
    }
  }

  const last = cells.length - 1;
  const positions = [0, ...range(checkpointCount - 2).map((i) => {
    const start = 1 + Math.floor(i * (last - 1) / (checkpointCount - 2));
    const end = 1 + Math.floor((i + 1) * (last - 1) / (checkpointCount - 2));
    return crypto.randomInt(start, end);
  }), last];
  const checkpoints = positions.map((index, i) => {
    const [r, c] = coordinate(cells[index], size);
    return { r, c, number: i + 1 };
  });
  const usedEdges = new Set(cells.slice(1).map((cell, i) => edgeKey(cells[i], cell)));
  const walls = shuffle(boardEdges(size).filter(([a, b]) => !usedEdges.has(edgeKey(a, b))))
    .slice(0, size === 6 ? 3 : 2)
    .map(([a, b]) => {
      const [r1, c1] = coordinate(a, size);
      const [r2, c2] = coordinate(b, size);
      return { r1, c1, r2, c2 };
    });
  return { prompt: { size, checkpoints, walls }, solution: { path: cells.map((cell) => coordinate(cell, size)) } };
}

function validateZip({ size, checkpoints, walls = [] }, solution) {
  const path = solution?.path;
  const conflicts = conflictList(size);
  if (!Array.isArray(path) || path.length > size * size) return conflicts.result(false);
  const visited = new Set();
  const numbered = new Map(checkpoints.map(({ r, c, number }) => [cellIndex([r, c], size), number]));
  const blocked = new Set(walls.map(({ r1, c1, r2, c2 }) =>
    edgeKey(cellIndex([r1, c1], size), cellIndex([r2, c2], size))));
  let lastNumber = 0;
  let previous = null;
  let complete = path.length === size * size;

  for (let i = 0; i < path.length; i++) {
    const point = path[i];
    if (!isCoordinate(point, size)) {
      complete = false;
      conflicts.add(previous);
      previous = null;
      continue;
    }
    const cell = cellIndex(point, size);
    const number = numbered.get(cell);
    if (visited.has(cell) || (number !== undefined && number !== lastNumber + 1) ||
        (i === 0 && number !== 1) || (i === path.length - 1 && number !== checkpoints.length)) {
      conflicts.add(point);
    }
    if (previous) {
      const distance = Math.abs(previous[0] - point[0]) + Math.abs(previous[1] - point[1]);
      if (distance !== 1 || blocked.has(edgeKey(cellIndex(previous, size), cell))) conflicts.add(previous, point);
    }
    if (number !== undefined) lastNumber = number;
    visited.add(cell);
    previous = point;
  }
  return conflicts.result(complete && visited.size === size * size);
}

const puzzles = Object.freeze({
  queens: { generate: generateQueens, validate: validateQueens },
  nonogram: { generate: generateNonogram, validate: validateNonogram },
  tango: { generate: generateTango, validate: validateTango },
  zip: { generate: generateZip, validate: validateZip },
});

module.exports = { puzzles, validateQueens, validateNonogram, validateTango, validateZip };
