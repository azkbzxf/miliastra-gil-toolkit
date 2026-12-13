import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { extname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

// 来源：https://github.com/fwxzql-76/miliastra-node-graph （MIT-style 合并，见 README 致谢）
// 本脚本经 Genshin-TS 官方 injector 做整图替换，不做裸字节写入，因此无偏移叠加风险。
const VERSION = '0.3.0'
const GRAPH_PATH = [10, 1, 1]
// 注意：此处的 readFields 只用于定位整图 blob 的「相对」区间；它不做坐标回写。
// 若要在 gil.py 里定点改 GraphNode.x/y（field 5/6 absolute fixed32），必须用
// absContentStart（绝对内容起点），不要 contentStart + start 双重叠加——那会改坏 name 字段。
const commands = {
  inspect: ['base'],
  replace: ['base', 'gia', 'id', 'out', 'allow-nonempty'],
  verify: ['base', 'candidate', 'id'],
}
const usage = `
node gil-graph.mjs inspect --base latest.gil
node gil-graph.mjs replace --base latest.gil --gia graph.gia --id 1073741825 --out test.gil [--allow-nonempty]
node gil-graph.mjs verify --base latest.gil --candidate test.gil --id 1073741825

Run replace from the npm project with genshin-ts@${VERSION}. Use your own graph index.
`

function check(condition, message) {
  if (!condition) throw new Error(message)
}

function readVarint(bytes, start) {
  let value = 0n
  for (let index = 0; index < 10 && start + index < bytes.length; index++) {
    const byte = bytes[start + index]
    check(index !== 9 || byte <= 1, 'Protobuf varint exceeds 64 bits')
    value |= BigInt(byte & 127) << BigInt(index * 7)
    if (byte < 128) return [value, start + index + 1]
  }
  throw new Error('Truncated protobuf varint')
}

function readFields(bytes) {
  const fields = []
  for (let start = 0; start < bytes.length;) {
    const [tag, tagEnd] = readVarint(bytes, start)
    const number = Number(tag >> 3n)
    const wire = Number(tag & 7n)
    check(tag <= 0xffffffffn && number > 0, 'Invalid protobuf field tag')
    let contentStart = tagEnd
    let end
    let value
    switch (wire) {
      case 0:
        [value, end] = readVarint(bytes, tagEnd)
        break
      case 1:
        end = tagEnd + 8
        break
      case 2: {
        const [length, afterLength] = readVarint(bytes, tagEnd)
        check(length <= BigInt(bytes.length - afterLength), `Truncated field ${number}`)
        contentStart = afterLength
        end = contentStart + Number(length)
        break
      }
      case 5:
        end = tagEnd + 4
        break
      default:
        throw new Error(`Unsupported wire type ${wire} in field ${number}`)
    }
    check(end <= bytes.length, `Truncated field ${number}`)
    fields.push({ number, wire, value, tag: bytes.subarray(start, tagEnd),
      data: bytes.subarray(contentStart, end), raw: bytes.subarray(start, end) })
    start = end
  }
  return fields
}

function unwrap(bytes, type) {
  check(bytes.length >= 24, 'Truncated GIL/GIA container')
  check(bytes.readUInt32BE(0) === bytes.length - 4 && bytes.readUInt32BE(16) === bytes.length - 24,
    'Invalid GIL/GIA lengths')
  check(bytes.readUInt32BE(4) === 1 && bytes.readUInt32BE(8) === 0x0326 && bytes.readUInt32BE(12) === type
    && bytes.readUInt32BE(bytes.length - 4) === 0x0679, 'Unsupported GIL/GIA header or file type')
  return bytes.subarray(20, -4)
}

function graphLocation(path) {
  return path.map(part => `${part.siblings[part.index].number}[${part.index}]`).join('.')
}

function scanSave(bytes) {
  const graphs = []
  function visit(siblings, path) {
    for (const [index, field] of siblings.entries()) {
      if (field.wire !== 2 || field.number !== GRAPH_PATH[path.length]) continue
      const foundPath = [...path, { siblings, index }]
      const fields = readFields(field.data)
      if (foundPath.length !== GRAPH_PATH.length) {
        visit(fields, foundPath)
        continue
      }
      const identity = fields.filter(item => item.number === 1 && item.wire === 2)
      check(identity.length === 1, `Missing or ambiguous graph identity at ${graphLocation(foundPath)}`)
      const graphFields = readFields(identity[0].data)
      const ids = graphFields.filter(item => item.number === 5 && item.wire === 0)
      const types = graphFields.filter(item => item.number === 2 && item.wire === 0)
      check(ids.length === 1 && ids[0].value > 0n && ids[0].value <= 0x7fffffffn
        && types.length <= 1 && (!types.length || types[0].value <= 0x7fffffffn),
        `Unsupported graph identity at ${graphLocation(foundPath)}`)
      const name = fields.find(item => item.number === 2 && item.wire === 2)?.data.toString('utf8')
      graphs.push({ id: Number(ids[0].value), type: types.length ? Number(types[0].value) : null,
        name: name ?? '', path: foundPath, bytes: field.data })
    }
  }

  visit(readFields(unwrap(bytes, 2)), [])
  return { bytes, graphs }
}

function onlyGraph(save, id) {
  const graphs = save.graphs.filter(graph => graph.id === id)
  check(graphs.length === 1, `Expected exactly one graph with index ${id}; found ${graphs.length}`)
  return graphs[0]
}

function describe(graph) {
  return { id: graph.id, type: graph.type, name: graph.name }
}

function verify(base, candidate, id) {
  check(base.bytes.subarray(4, 16).equals(candidate.bytes.subarray(4, 16))
    && base.bytes.subarray(-4).equals(candidate.bytes.subarray(-4)), 'Save header or trailer differs')
  const original = onlyGraph(base, id)
  const updated = onlyGraph(candidate, id)
  check(original.type === updated.type, 'Graph type changed')
  for (const [depth, old] of original.path.entries()) {
    const next = updated.path[depth]
    check(old.index === next.index && old.siblings.length === next.siblings.length,
      `Field structure changed at graph path depth ${depth}`)
    for (const [index, field] of old.siblings.entries()) {
      const other = next.siblings[index]
      const unchanged = index === old.index ? field.tag.equals(other.tag) : field.raw.equals(other.raw)
      check(unchanged, `Unrelated field changed at depth ${depth}, field ${field.number}, position ${index}`)
    }
  }

  return { before: describe(original), after: describe(updated), graphChanged: !original.bytes.equals(updated.bytes),
    unchangedOutsideTarget: true, baseSha256: sha256(base.bytes), candidateSha256: sha256(candidate.bytes) }
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

async function replace(base, giaBytes, id, allowNonEmpty) {
  const target = onlyGraph(base, id)
  unwrap(giaBytes, 3)
  const fromProject = createRequire(resolve('package.json'))
  let installed
  try {
    installed = fromProject('genshin-ts/package.json').version
  } catch {
    throw new Error(`Install genshin-ts@${VERSION} in the current npm project before running replace`)
  }
  check(installed === VERSION, `This workflow was verified with genshin-ts@${VERSION}; found ${installed}`)
  const load = specifier => import(pathToFileURL(fromProject.resolve(specifier)).href)
  const [{ createInjector }, { loadGiaProto }, { loadGiaGraph, getGraphId, extractGraphType }] = await Promise.all([
    load('genshin-ts/injector/index'), load('genshin-ts/injector/proto'), load('genshin-ts/injector/node_graph'),
  ])
  const { rootMessage, nodeGraphMessage } = loadGiaProto()
  const graph = loadGiaGraph(giaBytes, rootMessage, nodeGraphMessage)
  check(getGraphId(graph) === id, `GIA index is ${getGraphId(graph)}; recompile with index ${id}`)
  check(target.type !== null && extractGraphType(graph) === target.type,
    `GIA type ${extractGraphType(graph)} differs from save type ${target.type}; check mode and graph subtype`)

  const result = createInjector({ lang: 'en-US' }).injectManyBytes({
    gilBytes: base.bytes,
    items: [{ giaBytes, targetId: id }],
    skipNonEmptyCheck: allowNonEmpty,
  })
  const item = result.items[0]
  check(item?.status === 'ok' && item.targetId === id && result.stats.replacementCount === 1,
    item?.message ?? item?.error ?? 'Injector did not replace exactly the requested graph')
  return Buffer.from(result.bytes)
}

function filePath(path, extension) {
  check(path && extname(path).toLowerCase() === extension, `Expected a ${extension} path`)
  return resolve(path)
}

async function main() {
  const command = process.argv[2]
  if (!command || command === '--help') {
    console.log(usage.trim())
    return
  }
  check(Object.hasOwn(commands, command), `Unknown command ${command}. Run with --help`)
  const options = Object.fromEntries(commands[command].map(key => [key,
    { type: key === 'allow-nonempty' ? 'boolean' : 'string' }]))
  const { values } = parseArgs({ args: process.argv.slice(3), options })
  const sourcePath = filePath(values.base, '.gil')
  const base = scanSave(readFileSync(sourcePath))
  if (command === 'inspect') {
    console.log(JSON.stringify({ base: sourcePath, sha256: sha256(base.bytes), graphs: base.graphs.map(describe) }, null, 2))
    return
  }

  const id = Number(values.id)
  check(/^\d+$/.test(values.id ?? '') && Number.isInteger(id) && id > 0 && id <= 0x7fffffff,
    'Pass the decimal graph index using --id')
  if (command === 'verify') {
    const candidate = scanSave(readFileSync(filePath(values.candidate, '.gil')))
    console.log(JSON.stringify(verify(base, candidate, id), null, 2))
    return
  }

  const out = filePath(values.out, '.gil')
  const gia = readFileSync(filePath(values.gia, '.gia'))
  const result = await replace(base, gia, id, values['allow-nonempty'] === true)
  const report = verify(base, scanSave(result), id)
  check(base.bytes.equals(readFileSync(sourcePath)), 'Base file changed during the build')
  if (report.graphChanged) writeFileSync(out, result, { flag: 'wx' })
  console.log(JSON.stringify({ ...report, written: report.graphChanged ? out : null }, null, 2))
}

try {
  await main()
} catch (error) {
  console.error(`gil-graph: ${error.message}`)
  process.exitCode = 1
}
