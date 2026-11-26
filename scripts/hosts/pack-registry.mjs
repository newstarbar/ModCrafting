export const PACKS = [
  {
    host: 'gemini',
    id: 'gemini-cli',
    kind: 'installable',
    template: 'plugins/modcrafting-agent-packs/gemini-cli',
    required: ['gemini-extension.json', 'GEMINI.md'],
    install: 'gemini extensions install <this directory>',
    commands: { format: 'toml', directory: 'commands' }
  },
  {
    host: 'kiro',
    id: 'kiro',
    kind: 'installable',
    template: 'plugins/modcrafting-agent-packs/kiro',
    required: ['POWER.md', 'mcp.json', 'steering/modcrafting.md'],
    install: 'Kiro > Powers > Add Power from Local Path',
    commands: null
  },
  {
    host: 'qwen',
    id: 'qwen-code',
    kind: 'installable',
    template: 'plugins/modcrafting-agent-packs/qwen-code',
    required: ['qwen-extension.json', 'QWEN.md'],
    install: 'qwen extensions install <this directory>',
    commands: { format: 'toml', directory: 'commands' }
  }
]

export const PACK_BY_HOST = new Map(PACKS.map((pack) => [pack.host, pack]))
