import { g } from 'genshin-ts/runtime/core'

// Set this index to the server entity graph created in the destination level.
g.server({ id: 1073741825, name: 'GraphSmoke', type: 'entity', mode: 'beyond' })
  .on('whenEntityIsCreated', (_event, f) => {
    f.printString('[GSTS] server entity graph started')
  })
