import { describe, expect, it } from 'vitest';
import { restStretch, simulateChain, type ChainOptions } from './chain';

const base: ChainOptions = {
  method: 'xpbd',
  links: 20,
  substeps: 10,
  iterations: 1,
  stiffness: 1,
  compliance: 1e-3,
  duration: 6,
};

describe('hanging chain', () => {
  it('XPBD with enough substeps settles at the elastic stretch its compliance asks for', () => {
    const run = simulateChain({ ...base, substeps: 40, compliance: 2e-2 });
    expect(run.finalStretch).toBeCloseTo(restStretch(20, 2e-2), 0);
  });

  it('PBD stretches more with fewer iterations: its stiffness depends on the solver', () => {
    const few = simulateChain({ ...base, method: 'pbd', stiffness: 0.5, iterations: 2 });
    const many = simulateChain({ ...base, method: 'pbd', stiffness: 0.5, iterations: 20 });
    expect(few.finalStretch).toBeGreaterThan(2 * many.finalStretch);
  });

  it('spending the same work on substeps beats spending it on iterations', () => {
    const iterations = simulateChain({ ...base, substeps: 2, iterations: 10, compliance: 0 });
    const substeps = simulateChain({ ...base, substeps: 20, iterations: 1, compliance: 0 });
    expect(substeps.finalStretch).toBeLessThan(iterations.finalStretch / 4);
  });

  it('computes the ideal stretch from the tensions', () => {
    // One link carrying one 10 g mass: 0.0981 N × 0.01 m/N over 5 cm.
    expect(restStretch(1, 0.01)).toBeCloseTo((100 * 0.0981 * 0.01) / 0.05, 6);
  });
});
