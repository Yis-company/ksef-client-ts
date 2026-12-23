import { describe, it, expect, vi } from 'vitest';
import { assertPdfmakeVersion, loadPdfMake } from '../../../src/pdf/fonts.js';
import { KSeFPdfError } from '../../../src/pdf/errors.js';

// Simulate "pdfmake not installed": the dynamic import inside loadPdfMake fails.
// The version reader (createRequire on the real package.json) is unaffected, so
// this exercises the import-catch → friendly-error branch specifically.
vi.mock('pdfmake/js/base.js', () => {
  throw new Error('mock: module not found');
});

describe('assertPdfmakeVersion', () => {
  it('throws a friendly install error when pdfmake is absent (null version)', () => {
    expect(() => assertPdfmakeVersion(null)).toThrow(KSeFPdfError);
    expect(() => assertPdfmakeVersion(null)).toThrow(/npm i "pdfmake@\^0\.3\.16"/);
  });

  it('rejects an incompatible 0.2.x version with a clear message', () => {
    expect(() => assertPdfmakeVersion('0.2.23')).toThrow(/found 0\.2\.23/);
  });

  it('rejects a too-old 0.3.x version', () => {
    expect(() => assertPdfmakeVersion('0.3.15')).toThrow(KSeFPdfError);
  });

  it('accepts a supported version', () => {
    expect(() => assertPdfmakeVersion('0.3.16')).not.toThrow();
    expect(() => assertPdfmakeVersion('0.3.99')).not.toThrow();
  });
});

describe('loadPdfMake — friendly error when pdfmake import fails', () => {
  it('throws KSeFPdfError with an install hint instead of a raw resolver crash', async () => {
    await expect(loadPdfMake()).rejects.toBeInstanceOf(KSeFPdfError);
    await expect(loadPdfMake()).rejects.toThrow(/pdfmake/);
  });
});
