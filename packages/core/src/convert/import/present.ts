import type { SourceFormat } from './model'

/** Guesses the source format from the file name, keeping the chosen SQL dialect. */
export const formatForFile = (filename: string, current: SourceFormat): SourceFormat =>
  filename.endsWith('.dbml') ? 'dbml' : current === 'dbml' ? 'postgres' : current
