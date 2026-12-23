/**
 * Minimal ambient declarations for the pdfmake modules the renderer lazily
 * imports. We deliberately do NOT depend on `@types/pdfmake`: it does not type
 * these internal submodules, and keeping the shapes local keeps the `./pdf`
 * public types free of any pdfmake dependency (the "cold module" invariant).
 */
declare module 'pdfmake/js/base.js' {
  const mod: {
    default: new () => {
      createPdf(docDefinition: unknown): Promise<import('./fonts.js').PdfDocStream>;
      setFonts(fonts: Record<string, Record<string, string>>): void;
      setUrlAccessPolicy(callback: (url: string) => boolean): void;
      localAccessPolicy?: (path: string) => boolean;
    };
  };
  export default mod;
}
declare module 'pdfmake/js/virtual-fs.js' {
  const mod: {
    default: {
      existsSync(filename: string): boolean;
      writeFileSync(filename: string, content: string, encoding: 'base64'): void;
    };
  };
  export default mod;
}
declare module 'pdfmake/build/vfs_fonts.js' {
  const vfs: Record<string, string>;
  export default vfs;
}
