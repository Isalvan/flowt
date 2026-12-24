import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM script without type declarations
import { applyConfig } from '../scripts/apply-config.mjs';

describe('flowt.config.json', () => {
  it('is copied into every file that needs its values', () => {
    // If this fails, run: npm run config:apply
    expect(applyConfig({ check: true })).toEqual([]);
  });
});

describe('origen de la app Android', () => {
  it('es la web del VPS: aether-backend solo deja entrar desde ahí', () => {
    const capacitor = readFileSync('capacitor.config.ts', 'utf8');
    expect(capacitor).toContain("hostname: 'flowt.aetherhub.es'");
  });
});
