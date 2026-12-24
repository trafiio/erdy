#!/usr/bin/env bash
# Packs both packages, installs them into an empty project and uses them there,
# as someone installing from npm would. Run after `npm run build`.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

cd "$root"
npm pack ./packages/core/dist --pack-destination "$work" --silent
npm pack -w @erdy/cli --pack-destination "$work" --silent

cd "$work"
echo '{ "name": "consumer", "private": true, "type": "module" }' > package.json
npm install --silent --no-audit --no-fund ./*.tgz

cat > use.ts <<'TS'
import { exportSchema, importSchema } from '@erdy/core/convert'
import { translate, type MessageKey } from '@erdy/core/i18n'
import { parseFiles } from '@erdy/core/schema/include'
import { parseSchema } from '@erdy/core/schema/parse'

const schema = parseSchema('users:\n  id: serial pk\n')
if (schema.errors.length) throw new Error('parse failed')
if (!exportSchema(schema, 'prisma-postgres', 'en').text.includes('model users')) throw new Error('export failed')
const key: MessageKey = 'parse.include'
if (!translate('vi', key).includes('_include')) throw new Error('messages missing')
if (parseFiles('a.yml', () => 'a:\n  id: int\n').tables.length !== 1) throw new Error('include failed')
const imported = await importSchema('Table users { id int [pk] }', 'dbml')
if (!imported.yaml.includes('users')) throw new Error('import failed')
console.log('library ok')
TS
for resolution in nodenext bundler; do
  module=$([ "$resolution" = nodenext ] && echo nodenext || echo esnext)
  "$root/node_modules/.bin/tsc" --noEmit --strict --target es2022 --module "$module" --moduleResolution "$resolution" --types --lib es2023,dom use.ts
  echo "types ok ($resolution)"
done
sed 's/ as const//; s/, type MessageKey//; s/const key: MessageKey =/const key =/' use.ts > use.mjs
node use.mjs
node_modules/.bin/erdy check "$root/packages/cli/example/erdy.yml"
