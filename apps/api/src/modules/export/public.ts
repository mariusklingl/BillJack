// What others may use from the export module: reading an archive back (to verify it against its
// manifest) – tests of the whole app do. The archive itself is built by the job `export.build`.
export { readZip, ZipReadError, type ReadZipEntry } from './zip-reader.ts';
// The complete list of sources an archive is built from (kernel tables first) – the test of the
// whole app checks it against the database schema.
export { sourcesWithKernel } from './service.ts';
