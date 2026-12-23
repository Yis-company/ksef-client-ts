/**
 * Lazy `pdfmake` acquisition. `pdfmake` is an optional peer, so this is called
 * only from a render path — never at module load — which keeps `./pdf` a "cold"
 * import (see the subpath contract). On absence or an incompatible version we
 * throw a friendly, actionable error instead of a raw resolver crash.
 *
 * The version guard checks `^0.3.16` (`>=0.3.16 <0.4.0`) by semver, not by
 * feature-detection: the renderer uses pdfmake's internal module layout, which
 * a new minor may change without failing a shallow shape check.
 */
import { createRequire } from 'node:module';
import { KSeFPdfError } from './errors.js';

const REQUIRED_RANGE = '^0.3.16';
const INSTALL_HINT = `npm i "pdfmake@${REQUIRED_RANGE}"`;

/** Minimal structural view of the pdfmake server API we depend on. */
export interface PdfMakeLike {
  createPdf(docDefinition: unknown): Promise<PdfDocStream>;
}

/** The subset of pdfmake's PDFKit document stream `createPdfBuffer` drives. */
export interface PdfDocStream {
  on(event: 'data', cb: (chunk: Uint8Array) => void): void;
  on(event: 'end', cb: () => void): void;
  on(event: 'error', cb: (err: unknown) => void): void;
  end(): void;
}

function missingError(): KSeFPdfError {
  return new KSeFPdfError(
    `PDF rendering requires the optional peer dependency "pdfmake" (${REQUIRED_RANGE}), ` +
      `which is not installed. Install it with: ${INSTALL_HINT}`,
  );
}

/**
 * True iff `version` satisfies `^0.3.16` — i.e. `0.3.x` with `x >= 16`.
 *
 * The pattern is anchored at both ends and admits build metadata but not a
 * prerelease tag, which is what `^0.3.16` means: SemVer ranges exclude
 * prereleases unless the comparator carries one of its own. Matching a numeric
 * prefix alone let a prerelease through the compatibility guard — a build
 * the range does not accept and this renderer has not been tried against.
 */
export function satisfiesRequiredRange(version: string): boolean {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:\+[0-9A-Za-z.-]+)?$/.exec(version.trim());
  if (!m) return false;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = Number(m[3]);
  return major === 0 && minor === 3 && patch >= 16;
}

function readPdfmakeVersion(): string | null {
  try {
    const require = createRequire(import.meta.url);
    const pkg = require('pdfmake/package.json') as { version?: string };
    return typeof pkg.version === 'string' ? pkg.version : null;
  } catch {
    return null;
  }
}

/**
 * Assert the resolved pdfmake version is supported. `null` (not installed) →
 * friendly install error; a version outside `^0.3.16` (e.g. 0.2.x) → a clear
 * incompatible-version error. Extracted so it is unit-testable without a
 * live install.
 */
export function assertPdfmakeVersion(version: string | null): void {
  if (version === null) throw missingError();
  if (!satisfiesRequiredRange(version)) {
    throw new KSeFPdfError(
      `PDF rendering requires pdfmake ${REQUIRED_RANGE}, but found ${version}. Install: ${INSTALL_HINT}`,
    );
  }
}

// Namespaced so a host app's own pdfmake fonts are not overwritten: the virtual
// file system is shared by every pdfmake instance in the process.
const FONT_DIR = 'ksef-client-ts/';

// pdfmake ships Babel-built CommonJS with `exports.default`. Node's `import()`
// wraps that once more, while some loaders (Vite) unwrap it for us.
function cjsDefault<T>(mod: { default: { default: T } }): T {
  return mod.default.default ?? (mod.default as unknown as T);
}

/**
 * Resolve, version-check, and initialize a private pdfmake instance with the
 * bundled Roboto fonts. Remote and local file access are both denied: images
 * reach the document as data URIs only.
 * Throws {@link KSeFPdfError} if pdfmake is absent or outside `^0.3.16`.
 */
export async function loadPdfMake(): Promise<PdfMakeLike> {
  assertPdfmakeVersion(readPdfmakeVersion());

  let PdfMake;
  let virtualfs;
  let vfs;
  try {
    PdfMake = cjsDefault(await import('pdfmake/js/base.js'));
    virtualfs = cjsDefault(await import('pdfmake/js/virtual-fs.js'));
    vfs = (await import('pdfmake/build/vfs_fonts.js')).default;
  } catch {
    throw missingError();
  }

  for (const [name, data] of Object.entries(vfs)) {
    if (!virtualfs.existsSync(FONT_DIR + name)) {
      virtualfs.writeFileSync(FONT_DIR + name, data, 'base64');
    }
  }

  const pdfMake = new PdfMake();
  pdfMake.setFonts({
    Roboto: {
      normal: `${FONT_DIR}Roboto-Regular.ttf`,
      bold: `${FONT_DIR}Roboto-Medium.ttf`,
      italics: `${FONT_DIR}Roboto-Italic.ttf`,
      bolditalics: `${FONT_DIR}Roboto-MediumItalic.ttf`,
    },
  });
  pdfMake.setUrlAccessPolicy(() => false);
  pdfMake.localAccessPolicy = () => false;
  return pdfMake;
}

/**
 * Render a pdfmake document definition to PDF bytes.
 *
 * Assembly failures (a malformed image, say) reject `createPdf` itself; failures
 * while draining arrive on the stream's `error` event. Anything that is not an
 * `Error` is wrapped.
 */
export async function createPdfBuffer(pdfMake: PdfMakeLike, docDefinition: unknown): Promise<Uint8Array> {
  const wrap = (err: unknown): Error => (err instanceof Error ? err : new KSeFPdfError(String(err)));
  let stream: PdfDocStream;
  try {
    stream = await pdfMake.createPdf(docDefinition);
  } catch (err) {
    throw wrap(err);
  }

  return new Promise<Uint8Array>((resolve, reject) => {
    const fail = (err: unknown): void => reject(wrap(err));
    const chunks: Uint8Array[] = [];
    let size = 0;
    stream.on('data', (chunk) => {
      chunks.push(chunk);
      size += chunk.length;
    });
    stream.on('end', () => {
      const out = new Uint8Array(size);
      let at = 0;
      for (const chunk of chunks) {
        out.set(chunk, at);
        at += chunk.length;
      }
      resolve(out);
    });
    stream.on('error', fail);

    try {
      stream.end();
    } catch (err) {
      fail(err);
    }
  });
}
