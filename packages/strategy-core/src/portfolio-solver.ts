import solver from "javascript-lp-solver";

export interface CoverInstrument {
  id: string;
  tokenId: string;
  marketId: string;
  price: number;
  maxSize: number;
  payoutByState: Record<string, number>;
}

export interface CoverSolveInput {
  states: string[];
  instruments: CoverInstrument[];
  coverageTarget?: number;
  lotSize?: number;
}

export interface CoverSolveResult {
  solutionFound: boolean;
  totalCost: number;
  positions: Array<{ instrumentId: string; size: number }>;
}

export function solveMinCostCover(input: CoverSolveInput): CoverSolveResult {
  const coverageTarget = input.coverageTarget ?? 1;
  const lotSize = input.lotSize ?? 1;

  const model: {
    optimize: string;
    opType: "min";
    constraints: Record<string, { min?: number; max?: number }>;
    variables: Record<string, Record<string, number>>;
    ints: Record<string, 1>;
  } = {
    optimize: "cost",
    opType: "min",
    constraints: {},
    variables: {},
    ints: {},
  };

  for (const state of input.states) {
    model.constraints[`state_${state}`] = { min: coverageTarget };
  }

  for (const instrument of input.instruments) {
    const variableName = `x_${instrument.id}`;
    model.variables[variableName] = {
      cost: instrument.price * lotSize,
      max_qty: 1,
    };
    model.constraints[`cap_${instrument.id}`] = { max: instrument.maxSize / lotSize };
    model.variables[variableName][`cap_${instrument.id}`] = 1;

    for (const state of input.states) {
      model.variables[variableName][`state_${state}`] =
        (instrument.payoutByState[state] ?? 0) * lotSize;
    }

    model.ints[variableName] = 1;
  }

  const raw = solver.Solve(model as never) as Record<string, number | boolean | string>;

  if (!raw.feasible) {
    return { solutionFound: false, totalCost: Number.POSITIVE_INFINITY, positions: [] };
  }

  const positions = Object.keys(model.variables)
    .map((variableName) => {
      const qty = Number(raw[variableName] ?? 0);
      return {
        instrumentId: variableName.slice(2),
        size: qty * lotSize,
      };
    })
    .filter((position) => position.size > 0);

  return {
    solutionFound: positions.length > 0,
    totalCost: Number(raw.result ?? 0),
    positions,
  };
}
