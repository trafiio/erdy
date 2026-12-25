// What the library has to say, as codes and their values. It holds no text:
// each application writes its own words for them.

type Value = string | number
type NoParams = Record<never, never>

export interface Codes {
  'parse.yaml': { message: Value }
  'parse.tableLayout': NoParams
  'parse.partials': NoParams
  'parse.needsValue': { key: Value; column: Value }
  'parse.unknownProperty': { column: Value; key: Value }
  'parse.needsType': { column: Value }
  'parse.unknownWords': { words: Value; column: Value }
  'parse.actionsNeedRef': { column: Value }
  'parse.indexesList': NoParams
  'parse.indexShape': NoParams
  'parse.refsList': NoParams
  'parse.refShape': NoParams
  'parse.columnShape': { table: Value }
  'parse.color': NoParams
  'parse.groupColor': NoParams
  'parse.checksList': NoParams
  'parse.noPartial': { name: Value }
  'parse.indexColumn': { column: Value }
  'parse.noTable': { table: Value }
  'parse.noColumn': { table: Value; column: Value }
  'parse.setNull': NoParams
  'parse.groupsShape': NoParams
  'parse.groupTables': { name: Value }
  'parse.grouped': { table: Value }
  'parse.alias': { alias: Value }
  'parse.recordsList': NoParams
  'parse.notesShape': NoParams
  'parse.projectShape': NoParams
  'type.shape': NoParams
  'type.name': { name: Value }
  'type.enumValues': { name: Value }
  'type.enumDuplicate': { name: Value }
  'type.kind': { name: Value }
  'type.cycle': { name: Value }
  'type.noArgs': { name: Value }
  'type.alreadyArray': { name: Value }
  'type.defaultNotInEnum': { value: Value; name: Value }
  'export.noType': { where: Value }
  'export.noArray': { where: Value; database: Value }
  'export.unknownType': { where: Value; type: Value }
  'export.oracleUuid': { where: Value }
  'export.oracleAction': { where: Value; event: Value; action: Value }
  'export.mysqlSetDefault': { where: Value; database: Value }
  'export.junction': { from: Value; to: Value; table: Value }
  'export.emptyTable': { table: Value }
  'export.enumName': { name: Value }
  'export.lobKey': { where: Value; database: Value; type: Value; sized: Value }
  'export.fkNotKey': { where: Value; target: Value }
  'export.mssqlCascade': { where: Value }
  'export.oracleGrant': { table: Value }
  'export.oracleSchema': { name: Value }
  'export.indexType': { table: Value; database: Value; type: Value }
  'export.partialUnique': { table: Value; database: Value }
  'export.partialIndex': { table: Value; database: Value }
  'export.indexExpression': { table: Value; database: Value }
  'export.ormLobKey': { where: Value; type: Value; database: Value }
  'export.ormAction': { where: Value; action: Value }
  'export.ormIndexType': { table: Value; orm: Value; type: Value }
  'export.ormChecks': { table: Value; orm: Value }
  'export.ormRecords': { orm: Value }
  'export.ormSchema': { table: Value; database: Value }
  'export.prismaNoKey': { table: Value }
  'export.prismaEnum': { where: Value; database: Value }
  'export.prismaRelation': { where: Value }
  'rename.noTable': { table: Value }
  'rename.invalid': { name: Value }
  'rename.taken': { name: Value }
  'import.noTables': NoParams
  'import.renamedTable': { from: Value; to: Value }
  'import.renamedColumn': { from: Value; to: Value }
  'import.typeRewritten': { from: Value; to: Value }
  'import.expressionIndex': { table: Value }
  'import.missingRefTable': NoParams
  'import.skipped': { table: Value; clause: Value }
  'import.skippedObject': { kind: Value }
  'import.computed': { column: Value }
  'import.onUpdate': { column: Value }
  'import.missingForeignKey': { child: Value; parent: Value }
  'parse.include': NoParams
  'parse.includeShape': NoParams
  'parse.includeMissing': { path: Value }
  'parse.includeCycle': { path: Value }
  'parse.duplicateTable': { table: Value; file: Value }
  'parse.duplicateKey': { name: Value; section: Value; file: Value }
  'parse.sectionShape': { section: Value }
  'export.noAction': { where: Value; database: Value; event: Value; action: Value }
  'export.fkCycle': { where: Value; database: Value }
  'export.fkNoKey': { where: Value; database: Value }
  'export.fkType': { where: Value; database: Value }
  'export.sqliteIdentity': { where: Value }
  'export.sqliteForeignKeys': NoParams
  'export.mysqlCrossSchema': { where: Value; target: Value }
  'export.noIndex': { where: Value; database: Value; type: Value }
  'import.lostIncrement': { column: Value; type: Value }
  'export.fkMismatch': { where: Value; database: Value }
  'export.ormType': { where: Value; type: Value; near: Value }
  'check.fkType': { where: Value; type: Value; target: Value; targetType: Value }
  'check.fkNotKey': { where: Value; target: Value }
  'export.oracleUnqualified': { where: Value; target: Value }
  'import.syntax': { line: Value; message: Value }
}

export type Code = keyof Codes
type Args<K extends Code> = keyof Codes[K] extends never ? [] : [params: Codes[K]]

/** A code with its values; narrowing on the code types the values. */
export type Message = { [K in Code]: keyof Codes[K] extends never ? { code: K; params?: undefined } : { code: K; params: Codes[K] } }[Code]

export const msg = <K extends Code>(code: K, ...[params]: Args<K>) => (params ? { code, params } : { code }) as Message

/** Thrown when an input cannot be read at all. */
export class CodedError extends Error {
  readonly details: Message[]
  constructor(...details: Message[]) {
    super(details.map((d) => `${d.code}${d.params ? ` ${JSON.stringify(d.params)}` : ''}`).join('; '))
    this.details = details
  }
}

export type Warn = <K extends Code>(code: K, ...args: Args<K>) => void

/** Collects warnings, each one once. */
export function createWarnings(): { warn: Warn; list: () => Message[] } {
  const seen = new Map<string, Message>()
  return {
    warn: (code, ...[params]) => void seen.set(JSON.stringify([code, params]), (params ? { code, params } : { code }) as Message),
    list: () => [...seen.values()],
  }
}
