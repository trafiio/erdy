/** Maps database-specific type names to the short Erdy names. */
export function normalizeType(raw: unknown): { type: string; lossy: boolean } {
  let type = String(raw).trim().replace(/\s+/g, ' ')
  const array = type.endsWith('[]')
  if (array) type = type.slice(0, -2)
  const m = /^([^(]+?)(?:\s*\(([^)]*)\)\s*([^()]*))?$/.exec(type)
  if (!m) return { type: type.replace(/\W+/g, '_'), lossy: true }
  const base = `${m[1]} ${m[3] ?? ''}`.trim().toLowerCase()
  const args = m[2]?.replace(/\s*(char|byte)$/i, '').replace(/\s*,\s*/g, ',')
  const sized = (name: string) => (args ? `${name}(${args})` : name)
  let out: string
  if (/^int identity$/.test(base) || base === 'serial4') out = 'serial'
  else if (/^bigint identity$/.test(base) || base === 'serial8') out = 'bigserial'
  else if (['varchar', 'varchar2', 'nvarchar', 'nvarchar2', 'character varying'].includes(base))
    out = args?.toLowerCase() === 'max' ? 'text' : sized('varchar')
  else if (['char', 'nchar', 'character'].includes(base)) out = sized('char')
  else if (base === 'number')
    out = ({ 1: 'bool', 5: 'smallint', 10: 'int', 19: 'bigint' } as Record<string, string>)[args ?? ''] ?? sized('decimal')
  else if (['decimal', 'numeric'].includes(base)) out = sized('decimal')
  else if (base === 'tinyint' && args === '1') out = 'bool'
  else if (['int', 'integer', 'int4', 'mediumint'].includes(base)) out = 'int'
  else if (['bigint', 'int8'].includes(base)) out = 'bigint'
  else if (['smallint', 'int2'].includes(base)) out = 'smallint'
  else if (['bit', 'bool', 'boolean'].includes(base)) out = 'bool'
  else if (['double', 'double precision', 'binary_double', 'float8'].includes(base)) out = 'float'
  else if (['real', 'float4', 'binary_float'].includes(base)) out = 'real'
  else if (/^timestamp with(out)? time zone$/.test(base)) out = base.includes('without') ? 'datetime' : 'timestamptz'
  else if (['timestamp', 'datetime', 'datetime2'].includes(base)) out = 'datetime'
  else if (['timestamptz', 'datetimeoffset'].includes(base)) out = 'timestamptz'
  else if (['text', 'ntext', 'clob', 'nclob', 'longtext', 'mediumtext'].includes(base)) out = 'text'
  else if (['blob', 'longblob', 'mediumblob', 'bytea', 'varbinary', 'image'].includes(base)) out = 'blob'
  else if (base === 'uniqueidentifier') out = 'uuid'
  else {
    const name = base.replace(/\W+/g, '_')
    return { type: sized(name) + (array ? '[]' : ''), lossy: name !== base }
  }
  return { type: out + (array ? '[]' : ''), lossy: false }
}
